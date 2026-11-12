import { useEffect, useState } from 'react';

export const STEPS = [
  { id: 'connect', label: 'Connect' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'sign', label: 'Sign' },
  { id: 'identity', label: 'Identity token' },
  { id: 'near', label: 'NEAR' },
  { id: 'balances', label: 'Balances' },
  { id: 'sodax', label: 'Sodax swap' },
] as const;

export type StepId = (typeof STEPS)[number]['id'];

function current(): StepId {
  const id = location.hash.replace(/^#\/?/, '');
  return (STEPS.find((s) => s.id === id)?.id ?? 'connect') as StepId;
}

export function useRoute(): StepId {
  const [route, setRoute] = useState<StepId>(current);
  useEffect(() => {
    const onHash = () => {
      setRoute(current());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return route;
}

export const href = (id: StepId) => `#/${id}`;
