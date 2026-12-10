import { isValidISODate } from "@/lib/tasks/date-validation";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export interface DSASession {
  session_id: string; goal_id: string; problem_id: string; title: string;
  date: string; kind: string; estimated_minutes: number;
}

/** Validate service output before writing through the student's own RLS client. */
export function sessionTasks(value: unknown, userId: string, date: string, ownGoalIds: Set<string>) {
  if (!UUID.test(userId) || !isValidISODate(date)) throw new Error("Invalid task owner or date.");
  if (!Array.isArray(value) || value.length > 1000) throw new Error("Invalid DSA session list.");
  const seen = new Set<string>();
  return value.flatMap((raw: unknown) => {
    if (!raw || typeof raw !== "object") throw new Error("Invalid DSA session.");
    const s = raw as DSASession;
    if (typeof s.session_id !== "string" || !UUID.test(s.session_id)
      || typeof s.goal_id !== "string" || !UUID.test(s.goal_id)
      || typeof s.problem_id !== "string" || s.problem_id.length > 250
      || typeof s.title !== "string" || !s.title.trim()
      || !["practice", "revision", "retry"].includes(s.kind)
      || !Number.isInteger(s.estimated_minutes) || s.estimated_minutes < 1 || s.estimated_minutes > 1440
      || !isValidISODate(s.date)) throw new Error("Invalid DSA session fields.");
    if (s.date !== date || !ownGoalIds.has(s.goal_id) || seen.has(s.session_id)) return [];
    seen.add(s.session_id);
    return [{ id: s.session_id, user_id: userId, goal_id: s.goal_id,
      title: `DSA ${s.kind}: ${s.title}`.slice(0, 200), category: "dsa", status: "todo",
      description: `Problem: ${s.problem_id}. Record the outcome in this goal's DSA planner. Session completion alone does not count as a solved problem.`,
      due_date: date, occurrence_date: date, estimated_minutes: s.estimated_minutes,
      priority: "medium", energy_level: "high", urgency: 3, impact: 4, must_do: false }];
  });
}

export function eligibleDSATask(task: { category: string | null; occurrence_date: string | null }, date: string) {
  return task.category !== "dsa" || task.occurrence_date === date;
}
