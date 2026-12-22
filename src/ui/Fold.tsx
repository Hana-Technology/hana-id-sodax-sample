import type { ReactNode } from 'react';

/** Something most people don't need, closed until they open it. */
export function Fold({ summary, className = '', open, children }: { summary: string; className?: string; open?: boolean; children: ReactNode }) {
  return (
    <details className={`fold ${className}`.trim()} open={open}>
      <summary>{summary}</summary>
      {children}
    </details>
  );
}
