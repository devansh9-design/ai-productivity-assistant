"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { effectiveStatus, type SavedStatus } from "@/lib/tasks/pending-action";
import type { TaskStatus } from "@/lib/types";

interface TaskRowStatusValue {
  /** The status the row's controls show: one just saved, or the page's. */
  status: TaskStatus;
  /** True once the task was deleted (or its routine session skipped) here. */
  deleted: boolean;
  markSaved: (to: TaskStatus) => void;
  markDeleted: () => void;
}

const TaskRowStatusContext = createContext<TaskRowStatusValue | null>(null);

/**
 * Shares a task row's just-saved status between its timer and its action
 * buttons, so both change as soon as a save returns, before the page's
 * re-render arrives. The page's status takes over once it changes.
 */
export function TaskRowStatus({ pageStatus, children }: { pageStatus: TaskStatus; children: ReactNode }) {
  const [saved, setSaved] = useState<SavedStatus | null>(null);
  const [deleted, setDeleted] = useState(false);
  const value: TaskRowStatusValue = {
    status: effectiveStatus(pageStatus, saved),
    deleted,
    markSaved: (to) => setSaved({ from: pageStatus, to }),
    markDeleted: () => setDeleted(true),
  };
  return <TaskRowStatusContext.Provider value={value}>{children}</TaskRowStatusContext.Provider>;
}

export function useTaskRowStatus(): TaskRowStatusValue {
  const value = useContext(TaskRowStatusContext);
  if (!value) throw new Error("useTaskRowStatus must be used inside TaskRowStatus.");
  return value;
}
