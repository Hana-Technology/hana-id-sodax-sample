// The sample backend: `npm run server` (reads .env.local). Vite proxies the page's /api calls here.
import { createServer } from 'node:http';
import { createApp } from './app.ts';
import { placeholderAppIdProblem } from './app-id.ts';

const issuer = process.env.HANA_IDENTITY_ISSUER || 'https://hana-id-api-sandbox-dev.tingtc.workers.dev/v1/identity';
const appId = process.env.HANA_APP_ID ?? '';
const pins = (process.env.HANA_IDENTITY_PINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const port = Number(process.env.PORT ?? 8787);

const problem = placeholderAppIdProblem(appId);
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
  console.log(`  app id  ${appId || '(not set: set HANA_APP_ID in .env.local)'}`);
  console.log(
    pins.length
      ? `  pins    ${pins.length} key thumbprint(s)`
      : '  pins    none: the JWKS URL alone is trusted (fine for a testnet demo, not for anything of value)',
  );
});
