import react from '@vitejs/plugin-react';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';

// http://localhost:5173 must be one of the partner app's allowed web addresses (README). strictPort: fail rather than
// move to an address Journear Passport doesn't know. The main sample uses 5173 too: run one at a time.
const PORT = 5173;

type Partner = { appId: string; name: string; socialLogin: boolean; publishableKey: string };

/**
 * Stands in for Sodax's partner configuration service (`GET {api}/swaps/widget/config/{appId}`), with two more fields
 * per partner: `journear: { socialLogin, publishableKey }`. It answers after a short wait, as a real fetch does after
 * the widget has mounted. Two partners: A (switch on at start) and B (off at start).
 *
 * The demo's stand-in for Sodax's portal uses two more routes: `GET /__demo/partners` (every partner and its setting)
 * and `POST /__demo/switch?appId=…&on=true|false` (sets one partner's switch; without `on`, flips it).
 */
function partnerConfig(env: Record<string, string>): Plugin {
  const key = env.PARTNER_PUBLISHABLE_KEY ?? '';
  const partners = new Map<string, Partner>([
    ['partner-a', { appId: 'partner-a', name: 'Partner A', socialLogin: (env.PARTNER_SOCIAL_LOGIN ?? 'on') !== 'off', publishableKey: key }],
    [
      'partner-b',
      {
        appId: 'partner-b',
        name: 'Partner B',
        socialLogin: (env.PARTNER_B_SOCIAL_LOGIN ?? 'off') === 'on',
        publishableKey: env.PARTNER_B_PUBLISHABLE_KEY || key,
      },
    ],
  ]);
  const handle: Connect.NextHandleFunction = (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const json = (status: number, body: unknown) => {
      res.statusCode = status;
      res.setHeader('content-type', 'application/json');
      res.setHeader('cache-control', 'no-store');
      res.end(JSON.stringify(body));
    };
    if (req.method === 'GET' && url.pathname === '/__demo/partners') return json(200, [...partners.values()]);
    if (req.method === 'POST' && url.pathname === '/__demo/switch') {
      const p = partners.get(url.searchParams.get('appId') ?? 'partner-a');
      if (!p) return json(404, { error: 'unknown partner' });
      const on = url.searchParams.get('on');
      p.socialLogin = on === null ? !p.socialLogin : on === 'true';
      return json(200, p);
    }
    const m = /^\/swaps\/widget\/config\/([^/]+)$/.exec(url.pathname);
    if (req.method !== 'GET' || !m?.[1]) return next();
    const p = partners.get(decodeURIComponent(m[1]));
    setTimeout(() => {
      if (!p) return json(404, { error: 'unknown partner' });
      json(200, {
        appId: p.appId,
        feeBps: 10,
        feeReceiver: '0x0000000000000000000000000000000000000001',
        journear: { socialLogin: p.socialLogin, publishableKey: p.publishableKey },
      });
    }, 800);
  };
  return {
    name: 'partner-config',
    configureServer: server => void server.middlewares.use(handle),
    configurePreviewServer: server => void server.middlewares.use(handle),
  };
}

/** Journear Passport's web addresses for the environment, from the SDK's own list, so the page can check that it made
 * no request to them (and spot its hidden frame) without loading any of the SDK. */
async function journearOrigins(envName: string): Promise<string[]> {
  const require = createRequire(import.meta.url);
  const file = require.resolve('@hana-id/web/package.json').replace(/package\.json$/, 'dist/lib/envs.generated.js');
  const { HANA_ENVS } = (await import(pathToFileURL(file).href)) as { HANA_ENVS: Record<string, Record<string, unknown>> };
  const env = HANA_ENVS[envName] ?? {};
  const urls = Object.values(env).filter((v): v is string => typeof v === 'string' && v.startsWith('https://'));
  return [...new Set(urls.map(u => new URL(u).origin))];
}

const stub = (name: string) => fileURLToPath(new URL(`./src/stubs/${name}.ts`, import.meta.url));

export default defineConfig(async ({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const origins = await journearOrigins(env.VITE_HANA_ENV || 'sandbox-dev');
  return {
    plugins: [react(), partnerConfig(env)],
    define: { __JOURNEAR_ORIGINS__: JSON.stringify(origins) },
    resolve: {
      alias: {
        crypto: stub('crypto'),
        stream: stub('stream'),
        // wagmi/chains is `export * from 'viem/chains'`; importing it directly keeps the chain list's initialisation
        // ahead of Sodax's module-level chain array when the bundler wraps viem's chains.
        'wagmi/chains': 'viem/chains',
      },
    },
    optimizeDeps: {
      // In development, serve Journear Passport's SDK as its own files (their paths contain "@hana-id"), so the page
      // can show what was downloaded and when. Its dependency is pre-bundled up front, as Vite would on first use.
      exclude: ['@hana-id/web'],
      include: ['@hana-id/core', '@sodax/sdk'],
    },
    build: {
      rollupOptions: {
        output: {
          // The chunks that hold Journear Passport's SDK get a name that says so, so the page can tell them apart.
          // Only the name changes: the chunks are the ones Rollup makes for the add-on's dynamic import.
          chunkFileNames: (chunk: { moduleIds: string[] }) =>
            chunk.moduleIds.some(id => id.includes('/@hana-id/'))
              ? 'assets/journear-passport-sdk-[hash].js'
              : 'assets/[name]-[hash].js',
        },
      },
    },
    server: { port: PORT, strictPort: true },
    preview: { port: PORT, strictPort: true },
  };
});
