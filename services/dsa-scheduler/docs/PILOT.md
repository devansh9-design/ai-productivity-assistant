# DSA student pilot

Step 6 of `MASTER_PLAN.md`: run realistic weeks, measure completion, prediction
error and revision load, and change defaults only on evidence. A sheet's
completion count is never presented as interview readiness or mastery.

This guide has three parts: what simulated students already show, how to run the
pilot with real students, and how to read the results.

## 1. What simulated students show (2026-12-10)

`python -m dsa_scheduler.pilot simulate` runs synthetic students through the
real planner and history store: plan, confirm, study, log attempts, replan every
week, and cancel confirmed sessions when a smaller budget can't hold them. Each
student has a hidden "true speed" that the planner never sees; it only sees the
recorded minutes. Defaults: Striver order, 60 minutes a day, 45-minute starting
estimate, 20% review reserve, four weeks, five seeds per profile.

```powershell
$env:PYTHONPATH = "$PWD/src"
python -m dsa_scheduler.pilot simulate --seeds 5
```

| Profile | True speed | Solved | Missed | Practice error | Error, 2nd half | Review share | Final factor | Pending reviews | Cancelled |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| on_track | 1.0 | 0.79 | 0.0 | 0.28 | 0.28 | 0.0 | 1.0 | 21.0 | 0.0 |
| slow | 1.6 | 0.47 | 0.0 | 0.59 | 0.55 | 0.0 | 1.21 | 21.0 | 0.0 |
| very_slow | 2.6 | 0.11 | 0.0 | 0.67 | 0.67 | 0.0 | 1.03 | 21.0 | 0.0 |
| fast | 0.6 | 0.85 | 0.01 | 0.37 | 0.36 | 0.18 | 0.64 | 14.0 | 0.0 |
| misses_weekends | 1.0 | 0.55 | 0.29 | 0.27 | 0.26 | 0.0 | 0.99 | 15.0 | 0.0 |
| irregular | 1.2 | 0.48 | 0.33 | 0.31 | 0.36 | 0.0 | 1.16 | 15.0 | 0.0 |
| assisted | 1.1 | 0.79 | 0.0 | 0.29 | 0.28 | 0.0 | 1.07 | 21.0 | 0.0 |
| struggling | 1.3 | 0.44 | 0.0 | 0.38 | 0.36 | 0.0 | 1.13 | 21.0 | 0.0 |
| shrinking_budget | 1.0 | 0.85 | 0.0 | 0.28 | 0.29 | 0.31 | 1.0 | 7.0 | 14.0 |

*Solved* and *Missed* are shares of due sessions; the rest were failed attempts,
including running out of time. *Practice error* is the median of
|actual ÷ estimate − 1|. *Final factor* is the planner's learned duration factor
in week 4. *Pending reviews* are reviews the last replan could not fit.

Changing one setting at a time for an on-track student (five seeds each):

| Setting | Sessions due | Review sessions | Pending reviews | New problems solved |
| --- | ---: | ---: | ---: | ---: |
| Default: 60 min/day, 45-min problems | 28 | 0 | 21 | 22 |
| Review reserve 40% | 0 | 0 | 0 | 0 |
| 90 min/day (or 30-min problems) | 50 | 19 | 16 | 25 |
| 120 min/day | 77 | 21 | 34 | 50 |

What this suggests (these are hypotheses for the pilot to test, not tuned defaults):

1. **Reviews never happen when a day holds one problem.** Once the first plan is
   confirmed, every day is filled with a 45-minute problem and the 15 minutes
   left can't hold a 22-minute review. Reviews pile up at about five a week. At
   120 minutes a day reviews do happen, but they still build up faster than the
   20% reserve clears them.
2. **A larger reserve can produce an empty plan.** At 40%, 60 minutes leaves 36,
   which no 45-minute problem fits, so nothing is planned at all.
3. **Slow students' estimates barely adjust.** Calibration learns only from
   independent solves. A student who runs out of time logs a failure, which
   doesn't count, so the factor stays near 1.2 for a true speed of 1.6 and near
   1.0 for 2.6. The 2.0 cap would also stop it.
4. **A budget below the problem estimate stops all new practice.** Problems are
   never split, so when the budget fell to 30 minutes, every confirmed 45-minute
   session had to be cancelled and only reviews remained.
5. **Missed days are not made up.** Confirmed future days are already full, so
   missed problems only return when there is free capacity.
6. **Per-problem error stays around 0.3** even for an on-track student, because
   one global factor can't predict which problems are harder. The simulated
   noise is an assumption; the pilot measures the real figure.

## 2. Running the pilot

**Who and how long.** 5–10 students for four weeks, each with one DSA goal and a
sheet they chose. Include at least one student with little free time and one
with an irregular week, since those are where the simulation struggles.

**Consent.** Before starting, tell each student in writing what is recorded
(attempts, minutes, hints/editorials, plans and changes), that pilot reports
number students instead of naming them, how long data is kept, and that
deleting their account deletes their DSA history. Only start once they agree.

**What students do.**
- Set a realistic daily DSA budget, after classes and other goals.
- Confirm a plan, then replan once a week, and whenever their budget changes.
- Log every session they start. If they run out of time, log it as *failed* with
  the minutes spent: that is the evidence slow students' estimates need.
- Tick hint or editorial honestly; it changes review spacing, not a grade.
- Use *Change confirmed sessions* rather than ignoring sessions they can't do.

**Weekly check-in** (5 minutes per student): did the plan fit the week, which
sessions felt mis-sized, and were reviews useful or noise?

## 3. Reading the results

Run the report against production. It needs the `dsa_scheduler` connection
string from `HOSTING.md`; run it on your own machine and don't commit the output.

```powershell
$env:PYTHONPATH = "$PWD/src"
$env:DSA_DATABASE_URL = "<dsa_scheduler connection string>"
python -m dsa_scheduler.pilot report --as-of 2027-02-01
```

`--as-of` is the first date not yet counted as due. The report pools figures
across students and lists each one by number only. Per student it gives:

- **Completion:** due sessions solved, failed, skipped or missed, overall and by
  kind (practice, revision, retry).
- **Prediction:** median actual ÷ estimate, median absolute error and share
  within 25%, for practice and reviews, plus first half vs second half of
  practice to show whether estimates improve.
- **Revision load:** share of study minutes spent on reviews, and review
  sessions due.
- **Assistance:** share of solves that used a hint or editorial.
- **Progress:** unique and independently solved problems, which are activity
  counts, not readiness.

**Questions to answer before changing a default:**

| Question | Evidence | Possible change |
| --- | --- | --- |
| Do reviews get scheduled? | Review sessions due vs solves; students' check-ins | Reserve at least one review's length per day, or shorten review estimates |
| Do estimates converge? | Second-half vs first-half practice error; slow students' factor | Count timed-out failures in calibration; revisit the 0.5–2.0 cap |
| Is the 45-minute start too high or low? | Median actual ÷ estimate in week 1 | Change the form's default starting estimate |
| Do missed days pile up? | Missed share by week; replans with no free days | Plan less than the full budget so missed work has somewhere to go |
| Is review load worth it? | Review share vs students' check-ins | Change the 20% reserve |

Change a default only when a pattern holds across several students, and record
the evidence in `PROGRESS.md`. Rerun the simulation after any change to check
nothing else regressed.
