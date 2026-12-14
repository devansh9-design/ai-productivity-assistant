import { createTask } from "@/lib/tasks/actions";
import { ActionForm } from "@/components/action-form";
import { ActionSubmitButton } from "@/components/action-submit-button";
import { AddTaskLabel } from "@/components/theme-quest";

/**
 * Adding a task takes only a title; it is due today. Goal, estimate, priority,
 * due date and must do sit under "Details" for when they matter.
 */
export function NewTaskForm({ goals, today }: { goals: Array<{ id: string; title: string }>; today: string }) {
  return (
    <ActionForm action={createTask} className="mt-3">
      <div className="flex gap-2">
        <label htmlFor="new-task-title" className="sr-only">New task</label>
        <input id="new-task-title" name="title" required maxLength={200} className="input" placeholder="Add a task…" />
        <ActionSubmitButton pendingLabel="Adding…" className="btn-primary shrink-0"><AddTaskLabel /></ActionSubmitButton>
      </div>
      <details className="mt-2" id="add-task">
        <summary className="cursor-pointer text-sm text-slate-500">Details</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm text-slate-700" htmlFor="new-task-goal">
            Goal
            <select id="new-task-goal" name="goal_id" defaultValue="" className="input mt-1">
              <option value="">No goal</option>
              {goals.map((goal) => <option key={goal.id} value={goal.id}>{goal.title}</option>)}
            </select>
          </label>
          <label className="block text-sm text-slate-700" htmlFor="new-task-estimate">
            Minutes it will take
            <input id="new-task-estimate" name="estimated_minutes" type="number" min={1} max={1440} step={1} inputMode="numeric" className="input mt-1" placeholder="e.g. 45" />
          </label>
          <label className="block text-sm text-slate-700" htmlFor="new-task-priority">
            Priority
            <select id="new-task-priority" name="priority" defaultValue="medium" className="input mt-1">
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </label>
          <label className="block text-sm text-slate-700" htmlFor="new-task-due">
            Due
            <input id="new-task-due" name="due_date" type="date" defaultValue={today} className="input mt-1" />
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2" htmlFor="new-task-must-do">
            <input id="new-task-must-do" name="must_do" type="checkbox" className="h-4 w-4" />
            Must do today
          </label>
        </div>
      </details>
    </ActionForm>
  );
}
