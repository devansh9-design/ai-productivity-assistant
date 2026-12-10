"use client";

import { useEffect, useRef, useState } from "react";
import { deleteTask, updateTaskStatus } from "@/lib/tasks/actions";
import { effectiveStatus, runPendingAction, type SavedStatus } from "@/lib/tasks/pending-action";
import type { Task, TaskStatus } from "@/lib/types";

type Mode = "idle" | "completing" | "skipping" | "deferring" | "deleting";

const BUTTON_CLASS =
  "rounded-lg border px-3 py-1 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60";

export function TaskActionForm({ task }: { task: Task }) {
  const [mode, setMode] = useState<Mode>("idle");
  const [minutes, setMinutes] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Plain state, not useTransition: pending ends when the action returns, while a
  // transition would also wait for the page's re-render to stream in.
  const [isPending, setIsPending] = useState(false);
  // The status just saved, shown until the re-rendered page brings the same.
  const [saved, setSaved] = useState<SavedStatus | null>(null);
  const [deleted, setDeleted] = useState(false);
  const status = effectiveStatus(task.status, saved);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const confirmDeleteButton = useRef<HTMLButtonElement>(null);
  const wasDeleting = useRef(false);

  // The clicked Delete button disappears, so focus moves to "Yes, delete", and back to Delete on Cancel.
  useEffect(() => {
    if (mode === "deleting") confirmDeleteButton.current?.focus();
    else if (wasDeleting.current) deleteButton.current?.focus();
    wasDeleting.current = mode === "deleting";
  }, [mode]);

  function reset() {
    setMode("idle");
    setMinutes("");
    setReason("");
    setError(null);
  }

  function submit(nextStatus: TaskStatus, extra?: Record<string, string>) {
    setError(null);
    const formData = new FormData();
    formData.set("id", task.id);
    formData.set("status", nextStatus);
    if (extra) {
      for (const [key, value] of Object.entries(extra)) formData.set(key, value);
    }
    const from = task.status;
    void runPendingAction(() => updateTaskStatus(formData), {
      setPending: setIsPending,
      onSuccess: () => {
        setSaved({ from, to: nextStatus });
        reset();
      },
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
        else {
          setDeleted(true);
          reset();
        }
      },
      onError: () => setError("Could not delete the task."),
    });
  }

  // The card leaves the list once the page re-renders; until then it says what happened.
  if (deleted) {
    return <p role="status" className="text-sm text-slate-600">{task.routine_id ? "Skipped." : "Deleted."}</p>;
  }

  if (mode === "deleting") {
    return (
      <div role="group" aria-label={`Delete ${task.title}?`} className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-slate-700">Delete this task? This can&apos;t be undone.</p>
        <button
          type="button"
          disabled={isPending}
          ref={confirmDeleteButton}
          onClick={remove}
          className={`${BUTTON_CLASS} border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100`}
        >
          {isPending ? "Deleting…" : "Yes, delete"}
        </button>
        <button type="button" onClick={reset} className={`${BUTTON_CLASS} border-slate-300 text-slate-700 hover:bg-slate-100`}>
          Cancel
        </button>
        {error && <p className="w-full text-sm text-rose-600">{error}</p>}
      </div>
    );
  }

  if (mode === "completing") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm text-slate-700" htmlFor={`actual-minutes-${task.id}`}>
          Actual minutes
        </label>
        <input
          id={`actual-minutes-${task.id}`}
          type="number"
          min={0}
          step={1}
          value={minutes}
          onChange={(event) => setMinutes(event.target.value)}
          className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-sm text-slate-900"
          placeholder="optional"
          autoFocus
        />
        <button
          type="button"
          disabled={isPending}
          onClick={() => submit("completed", minutes ? { actual_minutes: minutes } : undefined)}
          className={`${BUTTON_CLASS} border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100`}
        >
          {isPending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={reset} className={`${BUTTON_CLASS} border-slate-300 text-slate-700 hover:bg-slate-100`}>
          Cancel
        </button>
        {error && <p className="w-full text-sm text-rose-600">{error}</p>}
      </div>
    );
  }

  if (mode === "skipping" || mode === "deferring") {
    const reasonStatus = mode === "skipping" ? "skipped" : "deferred";
    const label = mode === "skipping" ? "Skip" : "Defer";
    return (
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm text-slate-700" htmlFor={`reason-${task.id}`}>
          Reason
        </label>
        <input
          id={`reason-${task.id}`}
          type="text"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          className="min-w-[10rem] flex-1 rounded-lg border border-slate-300 px-2 py-1 text-sm text-slate-900"
          placeholder={`Why ${label.toLowerCase()} this task?`}
          maxLength={500}
          autoFocus
        />
        <button
          type="button"
          disabled={isPending || !reason.trim()}
          onClick={() => submit(reasonStatus, { reason: reason.trim() })}
          className={`${BUTTON_CLASS} border-slate-300 text-slate-700 hover:bg-slate-100`}
        >
          {isPending ? "Saving…" : `Save ${label.toLowerCase()}`}
        </button>
        <button type="button" onClick={reset} className={`${BUTTON_CLASS} border-slate-300 text-slate-700 hover:bg-slate-100`}>
          Cancel
        </button>
        {error && <p className="w-full text-sm text-rose-600">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {(status === "todo" || status === "deferred") && (
        <button
          type="button"
          disabled={isPending}
          onClick={() => submit("in_progress")}
          className={`${BUTTON_CLASS} border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100`}
        >
          {isPending ? "Saving…" : "Start task"}
        </button>
      )}
      {status !== "completed" && (
        <button
          type="button"
          disabled={isPending}
          onClick={() => setMode("completing")}
          className={`${BUTTON_CLASS} border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100`}
        >
          Complete
        </button>
      )}
      {status !== "skipped" && status !== "completed" && (
        <button
          type="button"
          disabled={isPending}
          onClick={() => setMode("skipping")}
          className={`${BUTTON_CLASS} border-slate-300 text-slate-700 hover:bg-slate-100`}
        >
          Skip
        </button>
      )}
      {status !== "deferred" && status !== "completed" && (
        <button
          type="button"
          disabled={isPending}
          onClick={() => setMode("deferring")}
          className={`${BUTTON_CLASS} border-slate-300 text-slate-700 hover:bg-slate-100`}
        >
          Defer
        </button>
      )}
      {status === "completed" && (
        <button
          type="button"
          disabled={isPending}
          onClick={() => submit("todo")}
          className={`${BUTTON_CLASS} border-slate-300 text-slate-700 hover:bg-slate-100`}
        >
          {isPending ? "Saving…" : "Reopen"}
        </button>
      )}
      {/* A routine's session is skipped rather than deleted, so only one-off tasks offer Delete. */}
      {!task.routine_id && (
        <button
          type="button"
          disabled={isPending}
          ref={deleteButton}
          onClick={() => setMode("deleting")}
          aria-label={`Delete ${task.title}`}
          className={`${BUTTON_CLASS} border-rose-200 text-rose-700 hover:bg-rose-50`}
        >
          Delete
        </button>
      )}
      {error && <p className="w-full text-sm text-rose-600">{error}</p>}
    </div>
  );
}
