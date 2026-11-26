// The demo page's entry. The polyfills first (Sodax's kit expects Node's Buffer), then the page watcher, so it sees
// every download from the start.
import '../polyfills.ts';
import '@fontsource-variable/schibsted-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './demo.css';
import { createRoot } from 'react-dom/client';
import { WidgetProviders } from '../widget/SwapWidget.tsx';
import { DemoPage } from './DemoPage.tsx';
import { watchPage } from './observers.tsx';

watchPage();
createRoot(document.getElementById('root') as HTMLElement).render(
  <WidgetProviders>
    <DemoPage />
  </WidgetProviders>,
);
