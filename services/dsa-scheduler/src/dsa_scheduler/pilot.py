"""Pilot evaluation: measure how plans hold up, on simulated or real students.

`evaluate` turns one student's attempts and confirmed sessions into completion,
prediction-error, revision-load and assistance figures. `simulate` drives the
real planner and history store through synthetic weeks (missed days, assisted
solves, hard sessions, shrinking budgets) so the figures can be checked before
real students use it. Simulated figures test the mechanics; only a real pilot
can justify changing defaults. Nothing here measures mastery or interview
readiness: a sheet's completion count is not either of those.
"""

import argparse
from datetime import date, timedelta
import json
import math
import os
from pathlib import Path
from random import Random
from statistics import median
import shutil
import tempfile
from uuid import NAMESPACE_URL, uuid5

from .adaptive import adaptive_plan, progress
from .history import History, PostgresHistory
from .sheets import prepare_sheet_request

ROOT = Path(__file__).resolve().parents[2]
REVIEW_KINDS = ("revision", "retry")
DISCLAIMER = ("Completion and solve counts describe study activity only. They are not a measure of "
              "mastery or interview readiness.")


def _ratio_stats(ratios):
    if not ratios:
        return {"samples": 0, "median_actual_to_estimate": None,
                "median_absolute_error": None, "within_25_percent": None}
    return {"samples": len(ratios),
            "median_actual_to_estimate": round(median(ratios), 2),
            "median_absolute_error": round(median(abs(r - 1) for r in ratios), 2),
            "within_25_percent": round(sum(abs(r - 1) <= 0.25 for r in ratios) / len(ratios), 2)}


def evaluate(attempts, sessions, as_of):
    """Figures for one student. Sessions dated before `as_of` count as due."""
    due = [s for s in sessions if s["date"] < as_of]
    latest = {}
    for attempt in sorted(attempts, key=lambda a: a.get("recorded_order", 0)):
        if attempt.get("session_id"):
            latest[attempt["session_id"]] = attempt
    outcomes = {"solved": 0, "failed": 0, "skipped": 0, "missed": 0}
    by_kind = {}
    for session in due:
        outcome = latest.get(session["session_id"], {}).get("outcome", "missed")
        outcomes[outcome] += 1
        kind = by_kind.setdefault(session["kind"], {"due": 0, "solved": 0})
        kind["due"] += 1
        kind["solved"] += outcome == "solved"

    session_kinds = {s["session_id"]: s["kind"] for s in sessions}
    worked = [a for a in attempts if a["outcome"] != "skipped" and a["minutes"] > 0 and a.get("estimated_minutes")]

    def kind_of(attempt):
        return (attempt.get("calibration") or {}).get("session_kind") or session_kinds.get(attempt.get("session_id"), "practice")

    practice = [a for a in worked if kind_of(a) == "practice"]
    reviews = [a for a in worked if kind_of(a) in REVIEW_KINDS]
    ordered = sorted(practice, key=lambda a: (a["attempt_date"], a.get("recorded_order", 0)))
    half = len(ordered) // 2
    total_minutes = sum(a["minutes"] for a in worked)
    solved = [a for a in attempts if a["outcome"] == "solved"]
    assisted = [a for a in solved if a["used_hint"] or a["used_editorial"]]
    count = len(due)
    return {
        "as_of": as_of,
        "sessions_due": count,
        "completion": {**outcomes,
                       "solved_rate": round(outcomes["solved"] / count, 2) if count else None,
                       "attempted_rate": round((outcomes["solved"] + outcomes["failed"]) / count, 2) if count else None,
                       "by_kind": by_kind},
        "prediction": {"practice": _ratio_stats([a["minutes"] / a["estimated_minutes"] for a in practice]),
                       "reviews": _ratio_stats([a["minutes"] / a["estimated_minutes"] for a in reviews]),
                       "practice_first_half": _ratio_stats([a["minutes"] / a["estimated_minutes"] for a in ordered[:half]]),
                       "practice_second_half": _ratio_stats([a["minutes"] / a["estimated_minutes"] for a in ordered[half:]])},
        "revision_load": {"review_minutes_share": round(sum(a["minutes"] for a in reviews) / total_minutes, 2) if total_minutes else None,
                          "review_sessions_due": sum(v["due"] for k, v in by_kind.items() if k in REVIEW_KINDS)},
        "assistance": {"solved_attempts": len(solved),
                       "with_hint_or_editorial": round(len(assisted) / len(solved), 2) if solved else None},
        "progress": {k: v for k, v in progress(attempts).items() if k != "solved_problem_ids"},
        "note": DISCLAIMER,
    }


def pool(reports):
    """Combine per-student figures without exposing who is who."""
    def mean(values):
        values = [v for v in values if v is not None]
        return round(sum(values) / len(values), 2) if values else None
    return {"students": len(reports),
            "sessions_due": sum(r["sessions_due"] for r in reports),
            "mean_solved_rate": mean(r["completion"]["solved_rate"] for r in reports),
            "mean_attempted_rate": mean(r["completion"]["attempted_rate"] for r in reports),
            "mean_practice_absolute_error": mean(r["prediction"]["practice"]["median_absolute_error"] for r in reports),
            "mean_review_minutes_share": mean(r["revision_load"]["review_minutes_share"] for r in reports),
            "mean_assisted_share": mean(r["assistance"]["with_hint_or_editorial"] for r in reports),
            "note": DISCLAIMER}


# Synthetic students. `speed` is how long the student really takes relative to
# the starting estimate; the planner never sees it, only the recorded minutes.
PROFILES = {
    "on_track": {"speed": 1.0},
    "slow": {"speed": 1.6},
    "very_slow": {"speed": 2.6},
    "fast": {"speed": 0.6},
    "misses_weekends": {"speed": 1.0, "missed_weekdays": [5, 6]},
    "irregular": {"speed": 1.2, "miss_rate": 0.3},
    "assisted": {"speed": 1.1, "hint_rate": 0.45, "editorial_rate": 0.15},
    "struggling": {"speed": 1.3, "fail_rate": 0.35},
    "shrinking_budget": {"speed": 1.0, "budget_from_week": {"3": 30}},
}
DEFAULTS = {"speed": 1.0, "miss_rate": 0.0, "missed_weekdays": [], "hint_rate": 0.1, "editorial_rate": 0.03,
            "fail_rate": 0.12, "noise": 0.35, "budget": 60, "budget_from_week": {}, "overrun": 1.25,
            "estimate": 45, "revision_percent": 20}
DIFFICULTY = {"easy": (0.7, 0.5), "medium": (1.0, 1.0), "hard": (1.6, 2.0)}


def _load(name):
    return json.loads((ROOT / "data" / name).read_text(encoding="utf-8"))


def simulate(profile, weeks=4, seed=1, start="2027-01-04", sheet_id="striver-a2z", limit=80, store=None):
    """Run one synthetic student through weekly plan, confirm, study and replan cycles."""
    settings = {**DEFAULTS, **PROFILES.get(profile, {})} if isinstance(profile, str) else {**DEFAULTS, **profile}
    rng = Random(seed)
    sheet = _load(f"sheets/{sheet_id}.json")
    difficulty = {p["id"]: p.get("difficulty") for p in _load("leetcode-catalogue.json")["problems"]}
    student, goal = f"pilot-{profile}-{seed}", str(uuid5(NAMESPACE_URL, f"pilot-goal-{profile}-{seed}"))
    practice = [e for e in sheet["entries"] if e["kind"] == "practice"]
    selected = [e["entry_id"] for e in practice][:limit]
    begin = date.fromisoformat(start)
    end = begin + timedelta(days=weeks * 7 - 1)
    owned = store is None
    folder = tempfile.mkdtemp(prefix="dsa-pilot-") if owned else None
    history = store or History(Path(folder) / "pilot.sqlite3")
    true_minutes, factors, cancelled, blocked, pending = {}, [], 0, 0, []

    def budget_on(day):
        week = (day - begin).days // 7 + 1
        minutes = settings["budget"]
        for from_week, value in sorted(settings["budget_from_week"].items(), key=lambda kv: int(kv[0])):
            if week >= int(from_week):
                minutes = value
        return minutes

    def replan(today):
        nonlocal cancelled, blocked
        request = {"sheet_id": sheet_id, "timezone": "Asia/Kolkata", "start_date": today.isoformat(),
                   "deadline": end.isoformat(), "revision_percent": settings["revision_percent"], "seed": seed,
                   "selected_entry_ids": selected, "include_paid": True, "include_unknown_access": True,
                   # The student only knows today's availability and assumes it holds.
                   "daily_budgets": [{"date": (today + timedelta(days=i)).isoformat(), "minutes": budget_on(today)}
                                     for i in range((end - today).days + 1)]}
        request["estimates"] = {p["id"]: settings["estimate"] for p in sheet["problems"]}
        for _ in range(60):
            prepared = prepare_sheet_request(request, sheet)
            attempts = history.attempts(student)
            plan = adaptive_plan(prepared, attempts, history.locked(student, goal))
            if not plan["locked_budget_conflicts"]:
                break
            # A smaller budget can't hold the confirmed work: cancel the last
            # unattempted session on each overbooked day, as a student would.
            blocked += 1
            for conflict in plan["locked_budget_conflicts"]:
                day = [s for s in history.locked(student, goal) if s["date"] == conflict["date"]]
                session = day[-1]
                change = history.preview_change(student, goal, session["session_id"], "cancel", None, today.isoformat())
                history.confirm_change(student, change["change_id"], session["session_id"], today.isoformat())
                cancelled += 1
        else:
            raise RuntimeError("could not resolve budget conflicts")
        factors.append(round(plan["duration_factor"], 2))
        pending.append(len(plan["pending_reviews"]))
        saved = history.save(student, goal, request, plan, history.version(student, goal),
                             max((a["recorded_order"] for a in attempts), default=0))
        history.confirm(student, saved["proposal_id"])

    def minutes_for(session):
        identity = session["problem_id"]
        if identity not in true_minutes:
            weight = DIFFICULTY.get(difficulty.get(identity), (1.0, 1.0))[0]
            true_minutes[identity] = settings["estimate"] * settings["speed"] * weight * math.exp(rng.gauss(0, settings["noise"]))
        scale = {"practice": 1.0, "retry": 0.8, "revision": 0.45}[session["kind"]]
        return max(3, round(true_minutes[identity] * scale * math.exp(rng.gauss(0, settings["noise"] / 2))))

    try:
        day = begin
        while day <= end:
            if (day - begin).days % 7 == 0:
                replan(day)
            missed = day.weekday() in settings["missed_weekdays"] or rng.random() < settings["miss_rate"]
            available = 0 if missed else budget_on(day) * settings["overrun"]
            spent = 0
            for session in [s for s in history.locked(student, goal) if s["date"] == day.isoformat()]:
                minutes = minutes_for(session)
                weight = DIFFICULTY.get(difficulty.get(session["problem_id"]), (1.0, 1.0))[1]
                fail = {"practice": 1.0, "retry": 0.7, "revision": 0.4}[session["kind"]] * settings["fail_rate"] * weight
                outcome = "failed" if rng.random() < fail else "solved"
                if spent + minutes > available:
                    if spent or not available:
                        break  # Out of time: the rest of today's sessions are missed.
                    # Ran out of time on the first problem: logged as failed with the time spent.
                    minutes, outcome = round(available), "failed"
                spent += minutes
                attempt = {"attempt_id": str(uuid5(NAMESPACE_URL, f"{student}:{session['session_id']}")),
                           "goal_id": goal, "problem_id": session["problem_id"], "attempt_date": day.isoformat(),
                           "timezone": "Asia/Kolkata", "outcome": outcome, "minutes": minutes,
                           "estimated_minutes": session["estimated_minutes"],
                           "used_hint": outcome == "solved" and rng.random() < settings["hint_rate"],
                           "used_editorial": outcome == "solved" and rng.random() < settings["editorial_rate"],
                           "session_id": session["session_id"]}
                history.record(student, attempt, calibration={
                    "session_kind": session["kind"],
                    "baseline_minutes": session.get("baseline_estimated_minutes") or session["estimated_minutes"]})
            day += timedelta(days=1)
        report = evaluate(history.attempts(student), history.locked(student, goal), (end + timedelta(days=1)).isoformat())
        report["simulation"] = {"profile": profile, "weeks": weeks, "seed": seed, "true_speed": settings["speed"],
                                "duration_factor_by_week": factors, "pending_reviews_by_week": pending,
                                "sessions_cancelled": cancelled,
                                "replans_blocked_by_confirmed_work": blocked}
        return report
    finally:
        if owned:
            close = getattr(history, "close", None)
            if close:
                close()
            shutil.rmtree(folder, ignore_errors=True)


def _summary(report):
    sim = report.get("simulation", {})
    practice = report["prediction"]["practice"]
    return (f"{sim.get('profile', '-'):17} due {report['sessions_due']:3}  solved {report['completion']['solved_rate']}"
            f"  missed {report['completion']['missed']:3}  practice error {practice['median_absolute_error']}"
            f" (first half {report['prediction']['practice_first_half']['median_absolute_error']},"
            f" second half {report['prediction']['practice_second_half']['median_absolute_error']})"
            f"  review share {report['revision_load']['review_minutes_share']}"
            f"  factor {sim.get('duration_factor_by_week')}  pending reviews {sim.get('pending_reviews_by_week')}"
            f"  cancelled {sim.get('sessions_cancelled')}")


def _table(results):
    """Mean figures per profile, as a Markdown table."""
    def mean(values):
        values = [v for v in values if v is not None]
        return round(sum(values) / len(values), 2) if values else None
    rows = ["| Profile | True speed | Solved | Missed | Practice error | Error, 2nd half | Review share | Final factor | Pending reviews | Cancelled |",
            "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"]
    for profile in dict.fromkeys(r["simulation"]["profile"] for r in results):
        group = [r for r in results if r["simulation"]["profile"] == profile]
        rows.append("| " + " | ".join(str(v) for v in (
            profile, group[0]["simulation"]["true_speed"],
            mean(r["completion"]["solved_rate"] for r in group),
            mean(r["completion"]["missed"] / r["sessions_due"] for r in group),
            mean(r["prediction"]["practice"]["median_absolute_error"] for r in group),
            mean(r["prediction"]["practice_second_half"]["median_absolute_error"] for r in group),
            mean(r["revision_load"]["review_minutes_share"] for r in group),
            mean(r["simulation"]["duration_factor_by_week"][-1] for r in group),
            mean(r["simulation"]["pending_reviews_by_week"][-1] for r in group),
            mean(r["simulation"]["sessions_cancelled"] for r in group))) + " |")
    return "\n".join(rows)


def main():
    parser = argparse.ArgumentParser(description="DSA pilot evaluation")
    commands = parser.add_subparsers(dest="command", required=True)
    sim = commands.add_parser("simulate", help="run synthetic students through the real planner")
    sim.add_argument("--profile", default="all", choices=["all", *PROFILES])
    sim.add_argument("--weeks", type=int, default=4)
    sim.add_argument("--seeds", type=int, default=3)
    sim.add_argument("--json", action="store_true")
    real = commands.add_parser("report", help="figures for real students (reads DSA_DATABASE_URL)")
    real.add_argument("--as-of", required=True, help="first date not yet counted as due, YYYY-MM-DD")
    real.add_argument("--db", help="SQLite file instead of DSA_DATABASE_URL")
    args = parser.parse_args()
    if args.command == "simulate":
        results = []
        for profile in (PROFILES if args.profile == "all" else [args.profile]):
            for seed in range(1, args.seeds + 1):
                results.append(simulate(profile, args.weeks, seed))
        if args.json:
            print(json.dumps(results, indent=2))
        else:
            for result in results:
                print(_summary(result))
            print()
            print(_table(results))
        return
    date.fromisoformat(args.as_of)
    if args.db:
        history = History(args.db)
    elif os.environ.get("DSA_DATABASE_URL"):
        history = PostgresHistory(os.environ["DSA_DATABASE_URL"])
    else:
        parser.error("set DSA_DATABASE_URL or pass --db")
    reports = [evaluate(history.attempts(s), history.locked(s), args.as_of) for s in history.students()]
    # Students are numbered, never named: the report is safe to share with the pilot group.
    print(json.dumps({"pooled": pool(reports),
                      "students": [{"student": i + 1, **r} for i, r in enumerate(reports)]}, indent=2))


if __name__ == "__main__":
    main()
