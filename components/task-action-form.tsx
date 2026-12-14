"use client";

import { useState, type MouseEvent } from "react";
import { MoreHorizontal } from "lucide-react";
import { deleteTask, updateTaskStatus } from "@/lib/tasks/actions";
import { runPendingAction } from "@/lib/tasks/pending-action";
import { useTaskRowStatus } from "@/components/task-row-status";
import type { Task, TaskStatus } from "@/lib/types";

/** Saves a status (or deletion) for one task row and shares the result with the row's timer. */
function useTaskUpdate(task: Task) {
  // Plain state, not useTransition: pending ends when the action returns, while a
  // transition would also wait for the page's re-render to stream in.
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const row = useTaskRowStatus();

  function setStatus(nextStatus: TaskStatus) {
    setError(null);
    const formData = new FormData();
    formData.set("id", task.id);
    formData.set("status", nextStatus);
    void runPendingAction(() => updateTaskStatus(formData), {
      setPending: setIsPending,
      onSuccess: () => row.markSaved(nextStatus),
      onError: (submitError) => setError(submitError instanceof Error ? submitError.message : "Could not update the task."),
    });
  }

  function remove() {
    setError(null);
    const formData = new FormData();
    formData.set("id", task.id);
    void runPendingAction(() => deleteTask(formData), {
      setPending: setIsPending,
      onSuccess: (result) => {
        if (result && "error" in result && result.error) setError(result.error);
        else row.markDeleted();
      },
      onError: () => setError("Could not delete the task."),
    });
  }

  return { ...row, isPending, error, setStatus, remove };
}

/** The row's tick box: ticking completes the task, unticking reopens it. */
export function TaskCheckbox({ task }: { task: Task }) {
  const { status, deleted, isPending, error, setStatus } = useTaskUpdate(task);
  if (deleted) return null;
  const done = status === "completed";
  return (
    <span className="flex flex-col">
      <input type="checkbox" checked={done} disabled={isPending} aria-label={done ? `Reopen ${task.title}` : `Mark ${task.title} done`}
        onChange={() => setStatus(done ? "todo" : "completed")}
        className="h-5 w-5 cursor-pointer rounded border-slate-300 accent-emerald-600 disabled:cursor-wait" />
      {error && <span role="alert" className="sr-only">{error}</span>}
    </span>
  );
}

const MENU_ITEM = "block w-full rounded px-3 py-1.5 text-left text-sm hover:bg-slate-100 disabled:opacity-60";
/** Closes the "⋯" menu a button sits in. */
const closeMenu = (event: MouseEvent<HTMLElement>) => event.currentTarget.closest("details")?.removeAttribute("open");

/** Skip, not today and delete, kept out of the way in a "⋯" menu. */
export function TaskMenu({ task }: { task: Task }) {
  const { status, deleted, isPending, error, setStatus, remove } = useTaskUpdate(task);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // The row leaves the list once the page re-renders; until then it says what happened.
  if (deleted) return <p role="status" className="text-sm text-slate-500">{task.routine_id ? "Skipped" : "Deleted"}</p>;
  if (status === "completed") return error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null;

  if (confirmingDelete) {
    return (
      <div role="group" aria-label={`Delete ${task.title}?`} className="flex items-center gap-2 text-sm">
        <button type="button" disabled={isPending} onClick={remove} autoFocus className="rounded-lg border border-rose-300 bg-rose-50 px-2 py-1 font-medium text-rose-700">
          {isPending ? "Deleting…" : "Delete"}
        </button>
        <button type="button" onClick={() => setConfirmingDelete(false)} className="rounded-lg px-2 py-1 text-slate-600 hover:bg-slate-100">Cancel</button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1">
      {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
      <details className="relative">
        <summary aria-label={`More for ${task.title}`} className="flex cursor-pointer list-none rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 [&::-webkit-details-marker]:hidden">
          <MoreHorizontal aria-hidden="true" className="h-5 w-5" />
        </summary>
        <div className="absolute right-0 z-20 mt-1 w-40 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
          {status !== "skipped" && <button type="button" disabled={isPending} onClick={(event) => { closeMenu(event); setStatus("skipped"); }} className={MENU_ITEM}>Skip</button>}
          {status !== "deferred" && <button type="button" disabled={isPending} onClick={(event) => { closeMenu(event); setStatus("deferred"); }} className={MENU_ITEM}>Not today</button>}
          {(status === "skipped" || status === "deferred") && <button type="button" disabled={isPending} onClick={(event) => { closeMenu(event); setStatus("todo"); }} className={MENU_ITEM}>Back to today</button>}
          {/* A routine's session is skipped rather than deleted, so only one-off tasks offer Delete. */}
          {!task.routine_id && <button type="button" onClick={(event) => { closeMenu(event); setConfirmingDelete(true); }} className={`${MENU_ITEM} text-rose-700`}>Delete</button>}
        </div>
      </details>
    </div>
  );
}
