import type { ReactNode } from "react";

/** Something that people should know before they go on. */
export function Notice({ label, children }: { label: string; children: ReactNode }) {
  return (
    <aside aria-label={label} className="rounded-lg border border-primary bg-primary/10 px-4 py-3">
      {children}
    </aside>
  );
}
