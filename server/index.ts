// The sample backend: `npm run server` (reads .env.local). Vite proxies the page's /api calls here.
import { createServer } from 'node:http';
import { createApp } from './app.ts';
import { configProblem, isPinned } from './verify.ts';

const issuer = process.env.HANA_IDENTITY_ISSUER || 'https://hana-id-api-sandbox-dev.tingtc.workers.dev/v1/identity';
const appId = process.env.HANA_APP_ID ?? '';
const pins = process.env.HANA_IDENTITY_PINS ?? '';
const port = Number(process.env.PORT ?? 8787);

// Without all its settings the backend doesn't start, so it can never check less than it should.
const problem = configProblem({ issuer, appId, pins });
if (problem) {
  console.error(problem);
  process.exit(1);
}

const handle = createApp({ issuer, appId, pins });
createServer((req, res) => {
  handle(req, res).catch(() => {
    res.writeHead(500).end();
  });
}).listen(port, '127.0.0.1', () => {
  console.log(`Sample backend on http://127.0.0.1:${port}`);
  console.log(`  issuer  ${issuer}`);
  console.log(`  app id  ${appId}`);
  console.log(
    isPinned({ pins })
      ? '  keys    pinned'
      : '  keys    not pinned (jwks-only): not for anything of value',
  );
});
