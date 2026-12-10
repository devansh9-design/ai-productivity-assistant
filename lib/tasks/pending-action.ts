import type { TaskStatus } from "@/lib/types";

/**
 * Runs a Server Action and reports when it is in flight. Pending ends as soon
 * as the action's promise settles, not when the page's re-render (from
 * revalidatePath) has streamed in, so a button never waits on the slow part.
 */
export async function runPendingAction<T>(
  action: () => Promise<T>,
  handlers: { setPending: (pending: boolean) => void; onSuccess: (result: T) => void; onError: (error: unknown) => void },
): Promise<void> {
  handlers.setPending(true);
  try {
    const result = await action();
    handlers.onSuccess(result);
  } catch (error) {
    handlers.onError(error);
  } finally {
    handlers.setPending(false);
  }
}

export type TimerPending = "starting" | "stopping" | null;

/** The timer button's label: each action shows its own pending text. */
export function timerButtonLabel(running: boolean, pending: TimerPending): string {
  if (running) return pending === "stopping" ? "Stopping…" : "Stop timer";
  return pending === "starting" ? "Starting…" : "Start timer";
}

/** A status the student just saved, remembered against the status the page showed then. */
export interface SavedStatus {
  from: TaskStatus;
  to: TaskStatus;
}

/**
 * The status the buttons should reflect: the one just saved, until the page's
 * own data catches up (or changes for any other reason), then the page's.
 */
export function effectiveStatus(pageStatus: TaskStatus, saved: SavedStatus | null): TaskStatus {
  return saved && saved.from === pageStatus ? saved.to : pageStatus;
}

/**
 * Whether a task row still shows its timer. Completing a task stops its timer on
 * the server, so the timer goes once that save returns, as it does on delete.
 */
export function showsTimer(status: TaskStatus, deleted: boolean): boolean {
  return !deleted && status !== "completed";
}
