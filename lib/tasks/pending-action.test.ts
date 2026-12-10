import { describe, expect, it } from "vitest";
import { effectiveStatus, runPendingAction, showsTimer, timerButtonLabel } from "@/lib/tasks/pending-action";

function recorder() {
  const events: string[] = [];
  return {
    events,
    handlers: {
      setPending: (pending: boolean) => events.push(pending ? "pending" : "idle"),
      onSuccess: (result: unknown) => events.push(`success ${String(result)}`),
      onError: (error: unknown) => events.push(`error ${error instanceof Error ? error.message : String(error)}`),
    },
  };
}

describe("runPendingAction", () => {
  it("is pending only while the action runs, and hands over its result", async () => {
    const { events, handlers } = recorder();
    let finish!: (value: string) => void;
    const run = runPendingAction(() => new Promise<string>((resolve) => (finish = resolve)), handlers);
    expect(events).toEqual(["pending"]);
    finish("session-1");
    await run;
    expect(events).toEqual(["pending", "success session-1", "idle"]);
  });

  it("clears pending and reports the error when the action fails", async () => {
    const { events, handlers } = recorder();
    await runPendingAction(() => Promise.reject(new Error("network down")), handlers);
    expect(events).toEqual(["pending", "error network down", "idle"]);
  });
});

describe("timerButtonLabel", () => {
  it("shows each action's own pending text", () => {
    expect(timerButtonLabel(false, "starting")).toBe("Starting…");
    expect(timerButtonLabel(true, "stopping")).toBe("Stopping…");
  });

  it("never shows the other action's pending text", () => {
    // The session can switch before pending clears; the label must still read right.
    expect(timerButtonLabel(true, "starting")).toBe("Stop timer");
    expect(timerButtonLabel(false, "stopping")).toBe("Start timer");
  });

  it("shows the action when nothing is pending", () => {
    expect(timerButtonLabel(false, null)).toBe("Start timer");
    expect(timerButtonLabel(true, null)).toBe("Stop timer");
  });
});

describe("effectiveStatus", () => {
  it("uses the page's status when nothing was saved", () => {
    expect(effectiveStatus("todo", null)).toBe("todo");
  });

  it("shows the saved status while the page still has the old one", () => {
    expect(effectiveStatus("todo", { from: "todo", to: "completed" })).toBe("completed");
  });

  it("goes back to the page's status once it changes", () => {
    expect(effectiveStatus("completed", { from: "todo", to: "completed" })).toBe("completed");
    // Changed elsewhere after the save: the page wins.
    expect(effectiveStatus("deferred", { from: "todo", to: "completed" })).toBe("deferred");
  });
});

describe("showsTimer", () => {
  it("shows the timer on open tasks", () => {
    for (const status of ["todo", "in_progress", "deferred", "skipped"] as const) expect(showsTimer(status, false)).toBe(true);
  });

  it("hides it once the task is completed or deleted", () => {
    expect(showsTimer("completed", false)).toBe(false);
    expect(showsTimer("todo", true)).toBe(false);
  });

  it("hides it as soon as Complete is saved, before the page catches up", () => {
    expect(showsTimer(effectiveStatus("in_progress", { from: "in_progress", to: "completed" }), false)).toBe(false);
  });
});
