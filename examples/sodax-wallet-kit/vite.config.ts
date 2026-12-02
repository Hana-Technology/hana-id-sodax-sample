import react from '@vitejs/plugin-react';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { standInMiddleware } from './server/node.ts';
import { SECURITY_HEADERS, partnerDefaults } from './server/stand-in.ts';

// http://localhost:5173 must be one of the partner app's allowed web addresses (README). strictPort: fail rather than
// move to an address Journear Passport doesn't know. The main sample uses 5173 too: run one at a time.
const PORT = 5173;

/**
 * The stand-ins for Sodax's partner settings (server/stand-in.ts): its configuration service
 * (`GET /swaps/widget/config/{appId}`) and the portal's two routes (`GET /__demo/partners`, `POST /__demo/switch`).
 * The hosted copy's Worker (server/worker.ts) answers them with the same code. Each visitor's switches are kept in a
 * cookie, so they survive a restart of this server; the starting values come from .env.local.
 *
 * `npm run build` also writes the partners as they start, keys included, to build/partner-defaults.json for the
 * Worker (wrangler bundles it into the Worker; it is not one of the page's files and is not committed).
 */
function partnerConfig(env: Record<string, string>): Plugin {
  const defaults = partnerDefaults(env);
  const handle = standInMiddleware(defaults);
  return {
    name: 'partner-config',
    configureServer: server => void server.middlewares.use(handle),
    configurePreviewServer: server => void server.middlewares.use(handle),
    writeBundle() {
      const dir = fileURLToPath(new URL('./build/', import.meta.url));
      mkdirSync(dir, { recursive: true });
      writeFileSync(`${dir}partner-defaults.json`, `${JSON.stringify(defaults, null, 2)}\n`);
      if (defaults.some(p => !p.publishableKey))
        this.warn('PARTNER_PUBLISHABLE_KEY is empty in .env.local: Journear Passport will not start on this build.');
    },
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
    // The same headers as the hosted copy's Worker gives (server/stand-in.ts).
    server: { port: PORT, strictPort: true, headers: { ...SECURITY_HEADERS } },
    preview: { port: PORT, strictPort: true, headers: { ...SECURITY_HEADERS } },
  };
});
