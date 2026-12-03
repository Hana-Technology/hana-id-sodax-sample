// Checks `npm run build` runs (vite.config.ts), so a build meant for the hosted copy can't go wrong quietly:
// - `settingsProblems`: before building, every partner key must be a test key and the page's Journear Passport
//   environment a test environment (from the SDK's own list of environments);
// - `checkBuild`: after building, nothing of Journear Passport's SDK, and no Journear Passport address, can be reached
//   from the page without the add-on's on-demand import. It follows what the browser loads by itself: index.html's
//   scripts, links and stylesheets, then every static import of those scripts, and so on. Dynamic `import()` is where
//   it stops: that runs only when the add-on asks for it (the partner's switch is on).
import { init, parse } from 'es-module-lexer';
import { TEST_KEY, type Partner } from './stand-in.ts';

/** Journear Passport's environments, from the SDK (`HANA_ENVS` in `@hana-id/web`'s envs.generated.js). */
export type HanaEnvs = Record<string, Record<string, unknown>>;

/** What stops a build: keys that aren't test keys, or an environment that isn't a test one. Empty when all is well. */
export function settingsProblems(partners: readonly Partner[], hanaEnv: string, envs: HanaEnvs): string[] {
  const problems: string[] = [];
  for (const p of partners)
    if (!TEST_KEY.test(p.publishableKey))
      problems.push(
        p.publishableKey
          ? `${p.name}'s publishable key is not a test key (pk_test_…). This demo runs on test networks only.`
          : `${p.name} has no publishable key: set PARTNER_PUBLISHABLE_KEY in .env.local (a pk_test_… key).`,
      );
  const env = Object.prototype.hasOwnProperty.call(envs, hanaEnv) ? envs[hanaEnv] : undefined;
  if (!env)
    problems.push(`VITE_HANA_ENV "${hanaEnv}" is not one of Journear Passport's environments (${Object.keys(envs).join(', ')}).`);
  else if (env.network !== 'testnet')
    problems.push(`VITE_HANA_ENV "${hanaEnv}" is not a test environment (its network is ${String(env.network)}).`);
  return problems;
}

/** A built file by its path from the build folder (`index.html`, `assets/x.js`), or undefined if there is none. */
export type ReadFile = (path: string) => string | undefined;
export type BuildReport = {
  problems: string[];
  /** Files the browser loads by itself (index.html's and everything they import statically). */
  loaded: string[];
  /** Files only an on-demand `import()` from those loads. */
  onDemand: string[];
};

const SDK_CHUNK = 'journear-passport-sdk';

/** Paths as the build folder has them: `/assets/x.js` and `./x.js` (from `assets/y.js`) are both `assets/x.js`. */
function resolve(from: string, spec: string): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(spec)) return undefined; // another site, or data:
  const url = new URL(spec, `https://build.invalid/${from}`);
  return decodeURIComponent(url.pathname.slice(1));
}

/**
 * Follows the page's loads from `index.html` and reports anything of Journear Passport's that is reachable without
 * an on-demand import: an SDK chunk (`journear-passport-sdk-…`) or an `@hana-id` file, imported statically or named
 * in index.html (script, modulepreload, preload, prefetch, stylesheet), or any reference to one of `origins` (Journear
 * Passport's web addresses) in those places, a preconnect included. It also checks the SDK's chunks are there and
 * still loaded on demand, so a build that folded the SDK into the page can't pass for one that loads none of it.
 */
export async function checkBuild(read: ReadFile, files: readonly string[], origins: readonly string[]): Promise<BuildReport> {
  await init;
  const problems: string[] = [];
  const ours = (ref: string) =>
    ref.includes(SDK_CHUNK) || ref.includes('@hana-id') || origins.some(o => ref.startsWith(o) || ref.startsWith(o.replace(/^https?:/, '')));

  const html = read('index.html');
  if (html === undefined) return { problems: ['There is no index.html in the build.'], loaded: [], onDemand: [] };
  const queue: string[] = [];
  const loaded = new Set<string>(['index.html']);
  const onDemand = new Set<string>();

  for (const tag of html.match(/<(script|link|img|iframe|source)\b[^>]*>/gi) ?? []) {
    for (const [, ref] of tag.matchAll(/\b(?:src|href)\s*=\s*["']?([^"'\s>]+)/gi)) {
      if (!ref) continue;
      if (ours(ref)) problems.push(`index.html loads ${ref} by itself: ${tag}`);
      const path = resolve('index.html', ref);
      if (path && !loaded.has(path) && read(path) !== undefined) {
        loaded.add(path);
        queue.push(path);
      }
    }
  }

  while (queue.length) {
    const file = queue.shift() as string;
    const code = read(file) ?? '';
    if (file.endsWith('.css')) {
      for (const [, ref] of code.matchAll(/(?:url\(\s*["']?|@import\s+["'])([^"')\s]+)/g))
        if (ref && ours(ref)) problems.push(`${file} loads ${ref} by itself.`);
      continue;
    }
    if (!file.endsWith('.js')) continue;
    const [imports] = parse(code, file);
    for (const imp of imports) {
      if (imp.n === undefined) continue; // import.meta, or an import() of a computed name
      const isStatic = imp.d === -1;
      const path = resolve(file, imp.n);
      if (!isStatic) {
        if (path) onDemand.add(path);
        continue;
      }
      if (ours(imp.n)) problems.push(`${file} imports ${imp.n} statically: it would load with the page.`);
      if (path && !loaded.has(path) && read(path) !== undefined) {
        loaded.add(path);
        queue.push(path);
      }
    }
  }

  const sdkChunks = files.filter(f => f.includes(SDK_CHUNK) && f.endsWith('.js'));
  if (sdkChunks.length === 0)
    problems.push(`No ${SDK_CHUNK}-… chunk in the build: the SDK is missing or no longer split out for the on-demand import.`);
  else if (![...onDemand].some(f => f.includes(SDK_CHUNK)))
    problems.push(`No file the page loads imports a ${SDK_CHUNK}-… chunk on demand.`);
  for (const f of loaded) if (f.includes(SDK_CHUNK) || f.includes('@hana-id')) problems.push(`${f} loads with the page.`);

  return { problems: [...new Set(problems)], loaded: [...loaded], onDemand: [...onDemand].filter(f => !loaded.has(f)) };
}
