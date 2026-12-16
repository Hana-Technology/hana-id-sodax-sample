import react from '@vitejs/plugin-react';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { relative, resolve as resolvePath, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { standInMiddleware } from './server/node.ts';
import { checkBuild, settingsProblems, type HanaEnvs } from './server/build-check.ts';
import { SECURITY_HEADERS, headersFile, partnerDefaults } from './server/stand-in.ts';

// http://localhost:5173 must be one of the partner app's allowed web addresses (README). strictPort: fail rather than
// move to an address Journear Passport doesn't know. The main sample uses 5173 too: run one at a time.
const PORT = 5173;

/**
 * The stand-ins for Sodax's partner settings (server/stand-in.ts): its configuration service
 * (`GET /swaps/widget/config/{appId}`) and the portal's two routes (`GET /__demo/partners`, `POST /__demo/switch`).
 * The hosted copy's Worker (server/worker.ts) answers them with the same code. Each visitor's switches are kept in a
 * cookie, so they survive a restart of this server; the starting values come from .env.local.
 *
 * `npm run build` also:
 * - stops before building unless every partner key is a test key and VITE_HANA_ENV a test environment (`npm run dev`
 *   only warns, so it still starts without a key);
 * - writes the partners as they start, keys included, to build/partner-defaults.json for the Worker (wrangler bundles
 *   it into the Worker; it is not one of the page's files and is not committed), and `_headers` into dist/ (the
 *   headers Cloudflare adds to the page's files);
 * - checks the built page loads nothing of Journear Passport's by itself (server/build-check.ts), and fails if it does.
 */
function partnerConfig(env: Record<string, string>, hanaEnv: string, envs: HanaEnvs, origins: string[]): Plugin {
  const defaults = partnerDefaults(env);
  const handle = standInMiddleware(defaults);
  const problems = settingsProblems(defaults, hanaEnv, envs);
  let outDir = '';
  let building = false;
  return {
    name: 'partner-config',
    configResolved(config) {
      outDir = resolvePath(config.root, config.build.outDir);
      building = config.command === 'build';
    },
    configureServer(server) {
      for (const p of problems) server.config.logger.warn(`partner settings: ${p}`);
      server.middlewares.use(handle);
    },
    configurePreviewServer: server => void server.middlewares.use(handle),
    buildStart() {
      if (building && problems.length) this.error(`Not building: ${problems.join(' ')}`);
    },
    writeBundle() {
      const dir = fileURLToPath(new URL('./build/', import.meta.url));
      mkdirSync(dir, { recursive: true });
      writeFileSync(`${dir}partner-defaults.json`, `${JSON.stringify(defaults, null, 2)}\n`);
      writeFileSync(resolvePath(outDir, '_headers'), headersFile());
    },
    async closeBundle() {
      if (!building) return;
      const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
        .filter(d => d.isFile())
        .map(d => relative(outDir, resolvePath(d.parentPath, d.name)).split(sep).join('/'));
      const read = (f: string) => (files.includes(f) ? readFileSync(resolvePath(outDir, f), 'utf8') : undefined);
      const report = await checkBuild(read, files, origins);
      if (report.problems.length) this.error(`The built page loads Journear Passport by itself: ${report.problems.join(' ')}`);
      this.info(
        `checked: the page loads ${report.loaded.length} files by itself, none of Journear Passport's; its SDK only through ` +
          `the add-on's on-demand import (${files.filter(f => f.includes('journear-passport-sdk') && f.endsWith('.js')).length} ` +
          `SDK chunks, ${report.onDemand.filter(f => f.includes('journear-passport-sdk')).length} of them imported directly).`,
      );
    },
  };
}

/** Journear Passport's environments, from the SDK's own list (no network: a file inside the installed SDK). */
async function hanaEnvs(): Promise<HanaEnvs> {
  const require = createRequire(import.meta.url);
  const file = require.resolve('@hana-id/web/package.json').replace(/package\.json$/, 'dist/lib/envs.generated.js');
  return ((await import(pathToFileURL(file).href)) as { HANA_ENVS: HanaEnvs }).HANA_ENVS;
}

/** Journear Passport's web addresses for the environment, so the page can check that it made no request to them (and
 * spot its hidden frame) without loading any of the SDK, and the build check can look for them. */
function journearOrigins(envs: HanaEnvs, envName: string): string[] {
  const env = Object.prototype.hasOwnProperty.call(envs, envName) ? envs[envName] : undefined;
  const urls = Object.values(env ?? {}).filter((v): v is string => typeof v === 'string' && v.startsWith('https://'));
  return [...new Set(urls.map(u => new URL(u).origin))];
}

const stub = (name: string) => fileURLToPath(new URL(`./src/stubs/${name}.ts`, import.meta.url));

export default defineConfig(async ({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // As the page reads it (src/widget/SwapWidget.tsx): `import.meta.env.VITE_HANA_ENV ?? 'sandbox-dev'`.
  const hanaEnv = env.VITE_HANA_ENV ?? 'sandbox-dev';
  const envs = await hanaEnvs();
  const origins = journearOrigins(envs, hanaEnv);
  return {
    plugins: [react(), partnerConfig(env, hanaEnv, envs, origins)],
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
      exclude: ['@hana-id/web', '@hana-id/sodax'],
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
