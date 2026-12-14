import type { ReactNode } from "react";

/** One dashboard section: a title, its content, and how it is worked out folded behind a small link. */
export function AnalyticsSection({ id, title, explanation, children }: { id: string; title: string; explanation: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} className="mt-6 card p-5">
      <h2 id={`${id}-title`} className="text-lg font-semibold text-slate-900">{title}</h2>
      <details className="mt-1">
        <summary className="cursor-pointer text-xs text-slate-500">How this works</summary>
        <p className="mt-1 text-sm text-slate-600">{explanation}</p>
      </details>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-600">{children}</p>;
}
