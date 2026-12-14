import type { Task } from "@/lib/types";

/** "Routine · 45 min · Due 2026-12-12": only the parts that are set and worth knowing on Today. */
export function taskMeta(task: Pick<Task, "routine_id" | "estimated_minutes" | "due_date" | "status">, today: string): string {
  return [
    task.routine_id ? "Routine" : null,
    task.estimated_minutes ? `${task.estimated_minutes} min` : null,
    // The due date only matters once it has passed.
    task.due_date && task.due_date < today && task.status !== "completed" ? `Due ${task.due_date}` : null,
    task.status === "skipped" ? "Skipped" : task.status === "deferred" ? "Not today" : null,
  ].filter(Boolean).join(" · ");
}
