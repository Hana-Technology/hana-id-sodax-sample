import type { HanaEvents } from '@hana-id/web';
import { useHana } from '@hana-id/react';
import { useEffect, useRef } from 'react';

/** Subscribes to one HanaClient event (`hana.on(...)`) for the component's lifetime. */
export function useHanaEvent<E extends keyof HanaEvents>(event: E, listener: (...args: HanaEvents[E]) => void): void {
  const { client } = useHana();
  const latest = useRef(listener);
  latest.current = listener;
  useEffect(() => {
    if (!client) return;
    const fn = (...args: HanaEvents[E]) => latest.current(...args);
    client.on(event, fn);
    return () => {
      client.off(event, fn);
    };
  }, [client, event]);
}
