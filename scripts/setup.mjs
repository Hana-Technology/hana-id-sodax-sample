// One-step setup, in either of two ways:
// - `npm run setup -- --key pk_test_… --app app_…`: checks Node and npm, writes .env.local from .env.example with your
//   two values, runs `npm install`, and prints the next command.
// - `npm run setup` with a filled-in .env.local already there: checks its values, installs, and prints the next command.
//   It never changes that file and never prints what is in it.
// Works in this folder and in examples/sodax-wallet-kit (its own `npm run setup` runs this file there).
// No dependencies: it runs before `npm install`.
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import util from 'node:util';

const USAGE = 'Usage: npm run setup -- --key pk_test_… --app app_… [--force]';
const PLACEHOLDER_KEY = 'pk_test_replace_me';
const PLACEHOLDER_APP = 'app_replace_me';
// The key goes into whichever of these the folder's .env.example has: the main sample's, then the wallet-kit example's.
const KEY_VARS = ['VITE_HANA_PUBLISHABLE_KEY', 'PARTNER_PUBLISHABLE_KEY'];
const APP_VAR = 'HANA_APP_ID';
const PINS_VAR = 'HANA_IDENTITY_PINS';
// The Journear environment, by the name each folder uses; .env.example holds the only right value.
const ENVIRONMENT_VARS = ['VITE_HANA_ENVIRONMENT', 'VITE_HANA_ENV'];

export class SetupError extends Error {}

/**
 * Reads `--key`, `--app` and `--force` (also `--key=…`).
 * @param {string[]} argv
 * @returns {{ key: string, app: string, force: boolean }}
 */
export function parseArgs(argv) {
  const out = { key: '', app: '', force: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = /** @type {string} */ (argv[i]);
    const [name, inline] = arg.startsWith('--') && arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];
    if (name === '--force') out.force = true;
    else if (name === '--key' || name === '--app') {
      const value = inline ?? argv[++i];
      if (value === undefined || value.startsWith('--')) throw new SetupError(`${name} needs a value. ${USAGE}`);
      out[name === '--key' ? 'key' : 'app'] = value.trim();
    } else if (name === '--help' || name === '-h') throw new SetupError(USAGE);
    else throw new SetupError(`Unknown option ${arg}. ${USAGE}`);
  }
  return out;
}

/**
 * `a >= b` for plain `x.y.z` versions (a leading `v` is ignored).
 * @param {string} a
 * @param {string} b
 */
export function versionAtLeast(a, b) {
  const parse = (/** @type {string} */ v) => v.trim().replace(/^v/, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return true;
}

/**
 * The lowest version a `>=x.y.z` range allows (the only form this repo's `engines` use), or null.
 * @param {string | undefined} range
 */
export function engineMinimum(range) {
  const m = /^\s*>=\s*v?(\d+(?:\.\d+){0,2})\s*$/.exec(range ?? '');
  return m ? /** @type {string} */ (m[1]) : null;
}

/**
 * Problems with the running Node and npm, against .nvmrc, `engines.node` and `packageManager`. Empty when fine.
 * @param {{ node: string, npm: string | null, userAgent?: string, nvmrc: string | null, engines?: string, packageManager?: string }} v
 * @returns {string[]}
 */
export function versionProblems(v) {
  const problems = [];
  const needNode = [v.nvmrc?.trim() || null, engineMinimum(v.engines)].filter((x) => x !== null);
  for (const need of needNode) {
    if (!versionAtLeast(v.node, need)) {
      problems.push(`Node ${v.node.replace(/^v/, '')} is too old: you need ${need} or newer (try: nvm install && nvm use).`);
      break;
    }
  }
  const agent = (v.userAgent ?? '').split('/')[0];
  if (agent && agent !== 'npm') problems.push(`Use npm here, not ${agent}: npm run setup -- --key … --app …`);
  const needNpm = /^npm@(\d+\.\d+\.\d+)/.exec(v.packageManager ?? '')?.[1];
  if (needNpm) {
    if (!v.npm) problems.push(`npm not found: you need npm ${needNpm} or newer.`);
    else if (!versionAtLeast(v.npm, needNpm)) problems.push(`npm ${v.npm} is too old: you need ${needNpm} or newer.`);
  }
  return problems;
}

/**
 * The app ID check. It mirrors the SDK's own rule for a token's `aud` (`@hana-id/core`, identity checks), which the
 * SDK doesn't export, plus a refusal of the placeholder.
 * @param {string} app
 */
export function isAppId(app) {
  return /^app_[A-Za-z0-9_-]{1,64}$/u.test(app) && app !== PLACEHOLDER_APP;
}

/**
 * .env.example with the key (and, where the file has it, the app ID) filled in. Everything else stays as is.
 * @param {string} example
 * @param {{ key: string, app: string }} values
 * @returns {{ text: string, keyVar: string, usesApp: boolean }}
 */
export function fillEnv(example, values) {
  const has = (/** @type {string} */ name) => new RegExp(`^${name}=`, 'm').test(example);
  const keyVar = KEY_VARS.find(has);
  if (!keyVar) throw new SetupError(`.env.example has none of ${KEY_VARS.join(', ')}: run this in the sample's folder.`);
  const usesApp = has(APP_VAR);
  // Function replacers, so a `$` in a value is written as is.
  let text = example.replace(new RegExp(`^${keyVar}=.*$`, 'm'), () => `${keyVar}=${values.key}`);
  if (usesApp) text = text.replace(new RegExp(`^${APP_VAR}=.*$`, 'm'), () => `${APP_VAR}=${values.app}`);
  return { text, keyVar, usesApp };
}

/**
 * The SDK's own key rule, copied exactly from `isPublishableKey` in `@hana-id/core`, for a check before `npm install` on
 * a fresh clone. The installed SDK's function is still the final check (a test keeps the two in step).
 * @param {string} key
 */
export function looksLikePublishableKey(key) {
  return /^pk_(?:test|live)_[1-9A-HJ-NP-Za-km-z]{16,64}$/u.test(key);
}

/**
 * Whether the backend starts with these pins (server/verify.ts has the same rule; a test keeps the two in step).
 * @param {string} pins
 */
export function looksLikePins(pins) {
  const list = pins.split(',').map((s) => s.trim()).filter(Boolean);
  return pins.trim() === 'jwks-only' || (list.length > 0 && list.every((p) => /^[A-Za-z0-9_-]{43}$/u.test(p)));
}

/**
 * What is wrong with a filled-in .env.local, one line each; empty when fine. Names the settings, never their values.
 * An environment left out is fine: both apps then use the one in .env.example.
 * @param {string} text .env.local
 * @param {string} example .env.example, which says what this folder uses
 * @param {(key: string) => boolean} [isKey]
 * @returns {string[]}
 */
export function envFileProblems(text, example, isKey = looksLikePublishableKey) {
  const values = util.parseEnv(text);
  const expected = util.parseEnv(example);
  const { keyVar, usesApp } = fillEnv(example, { key: 'x', app: 'x' });
  const problems = [];
  if (!isKey(values[keyVar] ?? '')) problems.push(`${keyVar} in .env.local isn't a publishable key (pk_test_…). Copy it again from Journear's email.`);
  if (usesApp && !isAppId(values[APP_VAR] ?? '')) problems.push(`${APP_VAR} in .env.local isn't an app ID (app_…). Copy it again from Journear's email.`);
  if (expected[PINS_VAR] && !looksLikePins(values[PINS_VAR] ?? '')) problems.push(`${PINS_VAR} in .env.local is missing or wrong. Copy that line from .env.example.`);
  for (const name of ENVIRONMENT_VARS) {
    if (expected[name] && values[name] && values[name] !== expected[name]) problems.push(`${name} in .env.local must be ${expected[name]}.`);
  }
  return problems;
}

/** @param {string} dir */
function findNvmrc(dir) {
  for (let d = resolve(dir); ; d = dirname(d)) {
    const f = join(d, '.nvmrc');
    if (existsSync(f)) return readFileSync(f, 'utf8').trim();
    if (dirname(d) === d) return null;
  }
}

/**
 * Loads the SDK's own key check from the folder's installed `@hana-id/core`, or null when it isn't installed yet.
 * @param {string} dir
 * @returns {Promise<((v: unknown) => boolean) | null>}
 */
export async function loadKeyCheck(dir) {
  const pkgDir = join(dir, 'node_modules', '@hana-id', 'core');
  if (!existsSync(join(pkgDir, 'package.json'))) return null;
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
  const entry = pkg.exports?.['.']?.import ?? pkg.module ?? pkg.main;
  const mod = await import(pathToFileURL(join(pkgDir, entry)).href);
  return typeof mod.isPublishableKey === 'function' ? mod.isPublishableKey : null;
}

/**
 * @typedef {object} SetupDeps
 * @property {string} dir The folder to set up (the one with package.json and .env.example).
 * @property {string[]} argv
 * @property {string} node `process.version`.
 * @property {string | null} npm The npm version, or null.
 * @property {string} [userAgent] `npm_config_user_agent`.
 * @property {(dir: string) => boolean} install Runs `npm install`; true when it worked.
 * @property {(dir: string) => Promise<((v: unknown) => boolean) | null>} [keyCheck]
 * @property {(line: string) => void} log
 */

/**
 * The whole setup. Throws SetupError with a one-line reason when it stops.
 * @param {SetupDeps} deps
 */
export async function setup(deps) {
  const { dir, log } = deps;
  if (!existsSync(join(dir, 'package.json')) || !existsSync(join(dir, '.env.example'))) {
    throw new SetupError("Run this in the sample's folder (the one with package.json and .env.example).");
  }
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const problems = versionProblems({
    node: deps.node,
    npm: deps.npm,
    userAgent: deps.userAgent,
    nvmrc: findNvmrc(dir),
    engines: pkg.engines?.node,
    packageManager: pkg.packageManager,
  });
  if (problems.length) throw new SetupError(problems.join('\n'));

  const args = parseArgs(deps.argv);
  const example = readFileSync(join(dir, '.env.example'), 'utf8');
  if (!args.key && !args.app && !args.force && lstatOrNull(join(dir, '.env.local'))) return setupFromFile(deps, example, nextStep(pkg));
  const { keyVar, usesApp } = fillEnv(example, { key: 'x', app: 'x' });
  if (!args.key || args.key === PLACEHOLDER_KEY) throw new SetupError(`Add your publishable key: ${USAGE}`);
  if (usesApp && !args.app) throw new SetupError(`Add your app ID: ${USAGE}`);
  if (usesApp && !isAppId(args.app)) throw new SetupError(`"${args.app}" isn't an app ID. It looks like app_… (from the email Journear sent you).`);
  const envFile = join(dir, '.env.local');
  const existing = lstatOrNull(envFile);
  if (existing?.isSymbolicLink()) throw new SetupError('.env.local is a link. Remove it, then run this again.');
  if (existing && !args.force) throw new SetupError('.env.local already exists. To replace it, add --force.');
  if (!looksLikePublishableKey(args.key)) throw badKey(args.key);

  const keyCheck = deps.keyCheck ?? loadKeyCheck;
  let isKey = await keyCheck(dir);
  if (isKey && !isKey(args.key)) throw badKey(args.key);
  log('Installing packages (npm install)…');
  if (!deps.install(dir)) throw new SetupError('npm install failed: see the messages above.');
  isKey ??= await keyCheck(dir);
  if (!isKey) throw new SetupError("Couldn't load the SDK's key check (@hana-id/core) after npm install.");
  if (!isKey(args.key)) throw badKey(args.key);

  // Checked again just before writing: never through a link, never over a file without --force.
  const now = lstatOrNull(envFile);
  if (now?.isSymbolicLink()) throw new SetupError('.env.local is a link. Remove it, then run this again.');
  if (now && !args.force) throw new SetupError('.env.local already exists. To replace it, add --force.');
  if (now) unlinkSync(envFile);
  writeFileSync(envFile, fillEnv(example, args).text, { mode: 0o600, flag: 'wx' });
  log(`Wrote .env.local (${keyVar}${usesApp ? `, ${APP_VAR}` : ''}).`);
  if (!usesApp && args.app) log('(This example has no backend, so it doesn\'t use the app ID.)');
  log(nextStep(pkg));
}

/** @param {{ scripts?: Record<string, string> }} pkg */
const nextStep = (pkg) => `Done. Next: ${pkg.scripts?.start ? 'npm start' : 'npm run dev'}   then open http://localhost:5173`;

/**
 * Setup with the .env.local that is already there: only ever read, never written.
 * @param {SetupDeps} deps
 * @param {string} example
 * @param {string} done
 */
async function setupFromFile(deps, example, done) {
  const { dir, log } = deps;
  const envFile = join(dir, '.env.local');
  const stat = lstatOrNull(envFile);
  if (stat?.isSymbolicLink()) throw new SetupError('.env.local is a link. Remove it, then run this again.');
  if (!stat?.isFile()) throw new SetupError(".env.local isn't a file. Remove it, then run this again.");
  /** @param {(key: string) => boolean} [isKey] */
  const check = (isKey) => {
    const problems = envFileProblems(readFileSync(envFile, 'utf8'), example, isKey);
    if (problems.length) throw new SetupError(problems.join('\n'));
  };
  check();
  log('Your .env.local looks right. Installing packages (npm install)…');
  if (!deps.install(dir)) throw new SetupError('npm install failed: see the messages above.');
  const isKey = await (deps.keyCheck ?? loadKeyCheck)(dir);
  if (!isKey) throw new SetupError("Couldn't load the SDK's key check (@hana-id/core) after npm install.");
  check(isKey);
  log(done);
}

/** @param {string} key */
function badKey(key) {
  return new SetupError(`"${key}" isn't a publishable key: it is pk_test_ or pk_live_ then 16–64 base58 characters. Copy it again from Journear's email.`);
}

/** @param {string} file */
function lstatOrNull(file) {
  try {
    return lstatSync(file);
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') return null;
    throw err;
  }
}

function npmVersion() {
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['--version'], { encoding: 'utf8', shell: process.platform === 'win32' });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** @param {string} dir */
function npmInstall(dir) {
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-fund'], {
    cwd: dir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  return r.status === 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  setup({
    dir: process.cwd(),
    argv: process.argv.slice(2),
    node: process.version,
    npm: npmVersion(),
    userAgent: process.env.npm_config_user_agent,
    install: npmInstall,
    log: (line) => console.log(line),
  }).catch((err) => {
    console.error(err instanceof SetupError ? err.message : err);
    process.exitCode = 1;
  });
}
