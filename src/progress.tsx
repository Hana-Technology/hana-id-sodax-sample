import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { StepId } from './route';

// Which steps the visitor has completed in this tab: drives the check marks in the flow rail. UI only.
interface Progress {
  done: ReadonlySet<StepId>;
  markDone(step: StepId): void;
}

const ProgressContext = createContext<Progress>({ done: new Set(), markDone: () => {} });

export function ProgressProvider({ children }: { children: ReactNode }) {
  const [done, setDone] = useState<ReadonlySet<StepId>>(new Set());
  const markDone = useCallback((step: StepId) => {
    setDone((prev) => (prev.has(step) ? prev : new Set([...prev, step])));
  }, []);
  const value = useMemo(() => ({ done, markDone }), [done, markDone]);
  return <ProgressContext.Provider value={value}>{children}</ProgressContext.Provider>;
}

export const useProgress = () => useContext(ProgressContext);
