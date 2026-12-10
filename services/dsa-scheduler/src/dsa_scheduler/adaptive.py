"""Transparent attempt-based estimates and spaced review; no LLM inference."""

from copy import deepcopy
from datetime import date, timedelta
from statistics import median

from .engine import generate_plan

INTERVALS = (1, 3, 7, 14, 30)


def progress(attempts):
    solved = {a["problem_id"] for a in attempts if a["outcome"] == "solved"}
    independent = {a["problem_id"] for a in attempts if a["outcome"] == "solved" and not a["used_hint"] and not a["used_editorial"]}
    return {"attempt_count": len(attempts), "unique_solved": len(solved),
            "independently_solved": len(independent), "solved_problem_ids": sorted(solved)}


def adaptive_plan(request, attempts, locked_sessions=()):
    request = deepcopy(request)
    # Validate the original contract before reducing budgets or marking fixed
    # assignments covered. Adaptation must not mask invalid source inputs.
    generate_plan(request)
    problems = {p["id"]: p for p in request["problems"]}
    start, deadline = date.fromisoformat(request["start_date"]), date.fromisoformat(request["deadline"])
    attempts = sorted((a for a in attempts if a["problem_id"] in problems and date.fromisoformat(a["attempt_date"]) <= start),
                      key=lambda a: (a["attempt_date"], a["recorded_order"]))
    solved = set(progress(attempts)["solved_problem_ids"])
    calibration = {}
    for attempt in attempts:
        evidence = attempt.get("calibration", {})
        if (attempt["outcome"] == "solved" and not attempt["used_hint"] and not attempt["used_editorial"]
                and evidence.get("session_kind", "practice") == "practice"):
            calibration.pop(attempt["problem_id"], None)
            calibration[attempt["problem_id"]] = attempt["minutes"] / (evidence.get("baseline_minutes") or attempt["estimated_minutes"])
    ratios = list(calibration.values())[-20:]
    factor = min(2.0, max(0.5, median(ratios))) if len(ratios) >= 3 else 1.0
    for problem in problems.values():
        problem["baseline_estimated_minutes"] = problem["estimated_minutes"]
        problem["estimated_minutes"] = min(1440, max(1, round(problem["estimated_minutes"] * factor)))

    budgets = {d["date"]: d["minutes"] for d in request["daily_budgets"]}
    original_budgets = dict(budgets)
    locked = {}
    seen = set()
    for session in locked_sessions:
        if start.isoformat() <= session["date"] <= deadline.isoformat() and session["session_id"] not in seen:
            locked.setdefault(session["date"], []).append(deepcopy(session))
            seen.add(session["session_id"])
    # Fixed practice assignments remain covered, but their dependents cannot move
    # ahead of them. Imported sheets do not yet assert prerequisite edges.
    locked_dates = {s["problem_id"]: day for day, sessions in locked.items() for s in sessions if s["kind"] in ("practice", "retry")}
    for identity, problem in problems.items():
        ancestors, todo = set(), list(problem.get("prerequisite_ids", []))
        while todo:
            parent = todo.pop()
            if parent in ancestors:
                continue
            ancestors.add(parent)
            if parent in problems:
                todo.extend(problems[parent].get("prerequisite_ids", []))
        dates = [locked_dates[p] for p in ancestors if p in locked_dates]
        if dates:
            problem["not_before_date"] = max(dates)
    request["completed_problem_ids"] = sorted((set(request.get("completed_problem_ids", [])) | solved | set(locked_dates)) & problems.keys())

    last, streaks, last_success_date = {}, {}, {}
    for attempt in attempts:
        identity = attempt["problem_id"]
        if attempt["outcome"] == "skipped":
            continue
        independent = attempt["outcome"] == "solved" and not attempt["used_hint"] and not attempt["used_editorial"]
        if independent:
            # Repeated submissions on one day are not spaced retrieval evidence.
            if last_success_date.get(identity) != attempt["attempt_date"]:
                streaks[identity] = streaks.get(identity, 0) + 1
                last_success_date[identity] = attempt["attempt_date"]
        else:
            streaks[identity] = 0
            last_success_date.pop(identity, None)
        if attempt["outcome"] != "skipped":
            last[identity] = attempt
    reviews = []
    for identity, attempt in last.items():
        interval = INTERVALS[min(max(streaks[identity] - 1, 0), len(INTERVALS) - 1)]
        due = date.fromisoformat(attempt["attempt_date"]) + timedelta(days=interval)
        if due <= deadline:
            review_minutes = problems[identity]["estimated_minutes"]
            needs_retry = attempt["outcome"] == "failed"
            if not needs_retry:
                review_minutes = round(review_minutes / 2)
            reviews.append({"problem_id": identity, "due_date": due.isoformat(),
                            "title": problems[identity]["title"], "estimated_minutes": max(5, review_minutes),
                            "kind": "retry" if needs_retry else "revision"})
    reviews.sort(key=lambda r: (r["due_date"], r["problem_id"]))
    fixed_review_ids = {s["problem_id"] for sessions in locked.values() for s in sessions if s["kind"] != "practice"}
    pending = [r for r in reviews if r["problem_id"] not in fixed_review_ids]
    placements, reserves, over = {}, {}, []
    for day in sorted(set(budgets) | set(locked)):
        fixed_minutes = sum(s["estimated_minutes"] for s in locked.get(day, []))
        remaining = max(0, budgets.get(day, 0) - fixed_minutes)
        if fixed_minutes > budgets.get(day, 0):
            over.append({"date": day, "locked_minutes": fixed_minutes, "budget_minutes": budgets.get(day, 0)})
        reserve = (remaining * request.get("revision_percent", 20) + 99) // 100
        reserves[day] = reserve
        placements[day] = []
        spent = 0
        for review in list(pending):
            fits = review["estimated_minutes"] <= remaining - spent
            within_target = review["estimated_minutes"] <= reserve
            first_due = not placements[day] and request.get("revision_percent", 20) > 0
            if review["due_date"] <= day and fits and (within_target or first_due):
                placements[day].append(review)
                reserve -= review["estimated_minutes"]
                spent += review["estimated_minutes"]
                pending.remove(review)
        reserves[day] = max(reserves[day], spent)
        budgets[day] = remaining - reserves[day]
    # A retry occupies review time, so don't also assign the same failed question
    # as new practice in this proposal.
    scheduled_retries = {r["problem_id"] for rows in placements.values() for r in rows if r["kind"] == "retry"}
    retry_dates = {r["problem_id"]: day for day, rows in placements.items() for r in rows if r["kind"] == "retry"}
    for problem in problems.values():
        ancestors, todo = set(), list(problem.get("prerequisite_ids", []))
        while todo:
            parent = todo.pop()
            if parent in ancestors:
                continue
            ancestors.add(parent)
            todo.extend(problems[parent].get("prerequisite_ids", []))
        dates = [retry_dates[p] for p in ancestors if p in retry_dates]
        if dates:
            problem["not_before_date"] = max([problem.get("not_before_date", start.isoformat()), *dates])
    request["completed_problem_ids"] = sorted(set(request["completed_problem_ids"]) | scheduled_retries)
    request["daily_budgets"] = [{"date": day, "minutes": minutes} for day, minutes in sorted(budgets.items())]
    request["revision_percent"] = 0
    proposal = generate_plan(request)
    sessions = []
    for day in proposal["days"]:
        key = day["date"]
        # Dependencies locked for this day and scheduled retries precede new
        # practice. The host app remains responsible for actual clock placement.
        sessions.extend({**s, "locked": True} for s in locked.get(key, []))
        sessions.extend({**r, "date": key, "locked": False} for r in placements.get(key, []))
        for assignment in day["assignments"]:
            sessions.append({**assignment, "date": key, "kind": "practice", "locked": False,
                             "baseline_estimated_minutes": problems[assignment["problem_id"]]["baseline_estimated_minutes"]})
    totals = [{"date": day, "budget_minutes": original_budgets.get(day, 0),
               "assigned_minutes": sum(s["estimated_minutes"] for s in sessions if s["date"] == day),
               "revision_reserved_minutes": reserves[day]} for day in sorted(budgets)]
    return {"algorithm_version": "adaptive-v1", "base_plan": proposal, "sessions": sessions, "daily_totals": totals,
            "duration_factor": factor, "calibration_samples": len(ratios), "progress": progress(attempts),
            "pending_reviews": pending, "locked_budget_conflicts": over,
            "feasible": proposal["feasible"] and not pending and not over,
            "policy": "Review intervals 1/3/7/14/30 days are heuristics; hints/editorials reset the interval. Same-day repeats do not advance spacing. Confirmed sessions remain fixed. This is not a mastery diagnosis."}


def recommend(goal, level, daily_minutes, days):
    if goal == "competitive_programming":
        choice, reason = "competitive-programming-roadmap", "Competitive programming goal matches the tiered roadmap."
    elif daily_minutes * days < 1800:
        choice, reason = "custom-leetcode-starter", "A short time budget favors an explicitly limited concept scope."
    elif level == "beginner" or goal == "fundamentals":
        choice, reason = "striver-a2z", "Structured progression suits fundamentals and prerequisite learning."
    else:
        choice, reason = "love-babbar-450", "Broad interview practice matches the stated preparation goal."
    return {"sheet_id": choice, "reason": reason, "automatic_substitution": False,
            "note": "Recommendation only; feasibility depends on selected scope and estimates. Source limitations still apply."}
