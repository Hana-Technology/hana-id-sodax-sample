import '@fontsource-variable/schibsted-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';

import { HanaProvider } from '@hana-id/react';
import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { appConfig } from './hana/config';
import { PreviewProvider } from './balances/addresses';
import { ProgressProvider } from './progress';
import { SetupNeeded } from './SetupNeeded';

// HanaProvider throws from its render when createHana refuses the config (an unknown environment, a malformed key).
class StartupBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { message: e instanceof Error ? e.message : String(e) };
  }
  render() {
    return this.state.message ? <SetupNeeded problem={{ kind: 'crash', message: this.state.message }} /> : this.props.children;
  }
}

const root = createRoot(document.getElementById('root')!);

root.render(
  <StrictMode>
    {appConfig.problem ? (
      <SetupNeeded problem={appConfig.problem} />
    ) : (
      <StartupBoundary>
        {/* One Hana client for the whole app. It reads config once, at mount. */}
        <HanaProvider config={appConfig.hana}>
          <ProgressProvider>
            <PreviewProvider>
              <App />
            </PreviewProvider>
          </ProgressProvider>
        </HanaProvider>
      </StartupBoundary>
    )}
  </StrictMode>,
);
