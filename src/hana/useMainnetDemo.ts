import { useHana } from '@hana-id/react';
import { useEffect, useState } from 'react';
import { watchMainnetDemo, type DemoState } from './mainnetDemo';

/** Hana's mainnet demo for this app (`hana.mainnetDemo`, `mainnetDemoChanged`), kept current for the component. */
export function useMainnetDemo(): DemoState {
  const { client } = useHana();
  const [state, setState] = useState<DemoState>({ status: 'checking' });
  useEffect(() => {
    if (!client) {
      setState({ status: 'checking' });
      return;
    }
    return watchMainnetDemo(client, setState);
  }, [client]);
  return state;
}
