import { sessionValidity, type AnalyticsSession } from "@/lib/analytics/metrics";
import type { Task } from "@/lib/types";

/**
 * Minutes of focus already logged on each task, by the same rule as Review's
 * analytics: a task's valid finished timer sessions, or, if it has none, the
 * actual minutes entered when it was completed. A running session is not
 * included; callers add its elapsed time live.
 */
export function focusMinutesByTask(tasks: Array<Pick<Task, "id" | "actual_minutes">>, sessions: AnalyticsSession[]): Map<string, number> {
  const timed = new Map<string, number>();
  for (const session of sessions) {
    if (sessionValidity(session) !== "valid") continue;
    timed.set(session.task_id, (timed.get(session.task_id) ?? 0) + (session.minutes as number));
  }
  return new Map(tasks.map((task) => [task.id, timed.get(task.id) ?? (task.actual_minutes && task.actual_minutes > 0 ? task.actual_minutes : 0)]));
}
