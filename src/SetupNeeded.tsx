import { Header } from './App';
import type { ConfigProblem } from './hana/config';
import { Notice } from './ui/Notice';
import { PageHead } from './ui/Panel';

// Shown instead of the app when .env.local is missing or wrong, so a first run explains itself.
export function SetupNeeded({ problem }: { problem: ConfigProblem | { kind: 'crash'; message: string } }) {
  const what =
    problem.kind === 'missing_key'
      ? 'There is no publishable key yet.'
      : problem.kind === 'bad_key'
        ? 'The publishable key doesn’t look like pk_test_… or pk_live_….'
        : problem.kind === 'unknown_env'
          ? `This SDK build doesn’t know the environment “${problem.env}”. Use sandbox-dev.`
          : `Journear couldn’t start: ${problem.message}`;
  return (
    <>
      <Header status={null} />
      <div className="layout" style={{ gridTemplateColumns: '1fr' }}>
        <main id="main">
          <PageHead title="One step before you start">{what}</PageHead>
          <div className="empty">
            <h2>Add your key to .env.local</h2>
            <p>
              Copy <code>.env.example</code> to <code>.env.local</code>, set <code>VITE_HANA_PUBLISHABLE_KEY</code> to your
              app’s key from the Journear partner portal, and restart <code>npm run dev</code>. The README explains how to get
              a key and allow <code>http://localhost:5173</code>.
            </p>
          </div>
          <Notice tone="info">
            <p>Publishable keys are public by design (they ship in your page); your allowed origins are what protect them.</p>
          </Notice>
        </main>
      </div>
    </>
  );
}
