"use client";

import { useEffect, useState } from "react";
import { startTaskSession, stopTaskSession } from "@/lib/task-sessions/actions";
import { runPendingAction, showsTimer, timerButtonLabel, type TimerPending } from "@/lib/tasks/pending-action";
import type { TaskSession } from "@/lib/types";
import { useTaskRowStatus } from "@/components/task-row-status";

function formatElapsed(startedAt: string, now: number): string {
  const elapsedMs = Math.max(0, now - new Date(startedAt).getTime());
  const totalMinutes = Math.floor(elapsedMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

export function TaskTimer({ taskId, activeSession }: { taskId: string; activeSession: TaskSession | null }) {
  const [session, setSession] = useState(activeSession);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  // Plain state, not useTransition: pending ends when the action returns, while a
  // transition would also wait for the page's re-render to stream in. Next already
  // applies that re-render in a transition of its own.
  const [pending, setPending] = useState<TimerPending>(null);
  const { status: rowStatus, deleted: rowDeleted } = useTaskRowStatus();

  useEffect(() => {
    if (!session) return;
    const interval = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, [session]);

  function run<T>(kind: Exclude<TimerPending, null>, action: () => Promise<T>, onSuccess: (result: T) => void, failure: string) {
    setError(null);
    void runPendingAction(action, {
      setPending: (isPending) => setPending(isPending ? kind : null),
      onSuccess,
      onError: (actionError) => setError(actionError instanceof Error ? actionError.message : failure),
    });
  }

  function handleStart() {
    const formData = new FormData();
    formData.set("task_id", taskId);
    run("starting", () => startTaskSession(formData), (newSession) => {
      setSession(newSession);
      setNow(Date.now());
    }, "Could not start the timer.");
  }

  function handleStop() {
    if (!session) return;
    const formData = new FormData();
    formData.set("session_id", session.id);
    run("stopping", () => stopTaskSession(formData), () => setSession(null), "Could not stop the timer.");
  }

  // Goes as soon as a Complete or Delete save returns, not when the page's re-render arrives.
  if (!showsTimer(rowStatus, rowDeleted)) return null;

  return (
    <div className="flex items-center gap-2">
      {session ? (
        <>
          <span className="text-xs font-medium text-indigo-700">Timer running · {formatElapsed(session.started_at, now)}</span>
          <button
            type="button"
            disabled={pending !== null}
            onClick={handleStop}
            className="rounded-lg border border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {timerButtonLabel(true, pending)}
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={pending !== null}
          onClick={handleStart}
          className="rounded-lg border border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {timerButtonLabel(false, pending)}
        </button>
      )}
      {error && <span className="text-xs text-rose-600">{error}</span>}
    </div>
  );
}
