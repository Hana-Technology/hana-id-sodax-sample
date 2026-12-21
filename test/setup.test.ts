import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPublishableKey } from '@hana-id/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  SetupError,
  engineMinimum,
  fillEnv,
  isAppId,
  loadKeyCheck,
  parseArgs,
  setup,
  versionAtLeast,
  versionProblems,
} from '../scripts/setup.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const KEY = 'pk_test_9fJk2mNpQrStUvWxYz';
const APP = 'app_9fJk2mNpQr';

describe('setup: arguments', () => {
  it('reads --key, --app and --force, in either form', () => {
    expect(parseArgs(['--key', KEY, '--app', APP])).toEqual({ key: KEY, app: APP, force: false });
    expect(parseArgs([`--key=${KEY}`, `--app=${APP}`, '--force'])).toEqual({ key: KEY, app: APP, force: true });
    expect(parseArgs([])).toEqual({ key: '', app: '', force: false });
  });

  it('refuses a missing value and an unknown option', () => {
    expect(() => parseArgs(['--key'])).toThrow(/--key needs a value/);
    expect(() => parseArgs(['--key', '--app', APP])).toThrow(/--key needs a value/);
    expect(() => parseArgs(['--kee', KEY])).toThrow(/Unknown option --kee/);
    expect(() => parseArgs(['--kee', KEY])).toThrow(SetupError);
  });
});

describe('setup: versions', () => {
  it('compares x.y.z versions', () => {
    expect(versionAtLeast('v22.12.0', '22.12.0')).toBe(true);
    expect(versionAtLeast('22.11.9', '22.12.0')).toBe(false);
    expect(versionAtLeast('24.0.0', '22.12')).toBe(true);
    expect(engineMinimum('>=22.12')).toBe('22.12');
    expect(engineMinimum('^22')).toBeNull();
  });

  it('accepts a new enough Node and npm', () => {
    expect(
      versionProblems({ node: 'v22.12.0', npm: '10.9.0', userAgent: 'npm/10.9.0 node/v22.12.0', nvmrc: '22.12.0', engines: '>=22.12', packageManager: 'npm@10.9.0' }),
    ).toEqual([]);
  });

  it('stops on an old Node (from .nvmrc or engines), an old npm, or pnpm', () => {
    expect(versionProblems({ node: 'v22.9.0', npm: '10.9.0', nvmrc: '22.12.0' })[0]).toMatch(/Node 22\.9\.0 is too old: you need 22\.12\.0/);
    expect(versionProblems({ node: 'v22.9.0', npm: '10.9.0', nvmrc: null, engines: '>=22.12' })).toHaveLength(1);
    expect(versionProblems({ node: 'v24.0.0', npm: '10.8.2', nvmrc: null, packageManager: 'npm@10.9.0' })[0]).toMatch(/npm 10\.8\.2 is too old/);
    expect(versionProblems({ node: 'v24.0.0', npm: null, nvmrc: null, packageManager: 'npm@10.9.0' })[0]).toMatch(/npm not found/);
    expect(versionProblems({ node: 'v24.0.0', npm: '11.0.0', userAgent: 'pnpm/9.0.0 npm/? node/v24', nvmrc: null })[0]).toMatch(/Use npm here, not pnpm/);
  });

  it("matches this repo's .nvmrc, engines and packageManager", () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const kit = JSON.parse(readFileSync(join(root, 'examples/sodax-wallet-kit/package.json'), 'utf8'));
    const nvmrc = readFileSync(join(root, '.nvmrc'), 'utf8').trim();
    expect(engineMinimum(pkg.engines.node)).toBe(nvmrc.replace(/\.0$/, ''));
    expect(kit.engines).toEqual(pkg.engines);
    expect(kit.packageManager).toBe(pkg.packageManager);
    expect(pkg.packageManager).toMatch(/^npm@\d+\.\d+\.\d+$/);
  });
});

describe('setup: key and app ID', () => {
  it("uses the SDK's own key check, loaded from the installed @hana-id/core", async () => {
    const check = await loadKeyCheck(root);
    expect(check).toBe(isPublishableKey);
    expect(await loadKeyCheck(mkdtempSync(join(tmpdir(), 'ezs-')))).toBeNull();
  });

  it('checks the app ID and refuses the placeholder', () => {
    expect(isAppId(APP)).toBe(true);
    expect(isAppId('app_replace_me')).toBe(false);
    expect(isAppId('pk_test_abc')).toBe(false);
    expect(isAppId('app_')).toBe(false);
  });

  it('fills in only the key and app ID, in either sample', () => {
    const main = fillEnv(readFileSync(join(root, '.env.example'), 'utf8'), { key: KEY, app: APP });
    expect(main.keyVar).toBe('VITE_HANA_PUBLISHABLE_KEY');
    expect(main.usesApp).toBe(true);
    expect(main.text).toContain(`\nVITE_HANA_PUBLISHABLE_KEY=${KEY}\n`);
    expect(main.text).toContain(`\nHANA_APP_ID=${APP}\n`);
    expect(main.text).toContain('\nVITE_HANA_ENVIRONMENT=sandbox-dev\n');
    const kit = fillEnv(readFileSync(join(root, 'examples/sodax-wallet-kit/.env.example'), 'utf8'), { key: KEY, app: APP });
    expect(kit.keyVar).toBe('PARTNER_PUBLISHABLE_KEY');
    expect(kit.usesApp).toBe(false);
    expect(kit.text).toContain(`\nPARTNER_PUBLISHABLE_KEY=${KEY}\n`);
    expect(kit.text).toContain('\nPARTNER_B_PUBLISHABLE_KEY=\n');
    expect(() => fillEnv('FOO=1\n', { key: KEY, app: APP })).toThrow(/none of/);
  });
});

describe('setup: the whole run', () => {
  let dir = '';
  let installs = 0;
  let lines: string[] = [];
  const run = (argv: string[], over: Partial<Parameters<typeof setup>[0]> = {}) =>
    setup({
      dir,
      argv,
      node: 'v22.12.0',
      npm: '10.9.0',
      install: () => {
        installs++;
        return true;
      },
      keyCheck: async () => isPublishableKey,
      log: (l: string) => lines.push(l),
      ...over,
    });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ezs-'));
    copyFileSync(join(root, '.env.example'), join(dir, '.env.example'));
    copyFileSync(join(root, '.nvmrc'), join(dir, '.nvmrc'));
    writeFileSync(join(dir, 'package.json'), readFileSync(join(root, 'package.json')));
    installs = 0;
    lines = [];
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('writes .env.local (0600), installs, and prints the next command', async () => {
    await run(['--key', KEY, '--app', APP]);
    const env = readFileSync(join(dir, '.env.local'), 'utf8');
    expect(env).toContain(`VITE_HANA_PUBLISHABLE_KEY=${KEY}`);
    expect(env).toContain(`HANA_APP_ID=${APP}`);
    expect(statSync(join(dir, '.env.local')).mode & 0o777).toBe(0o600);
    expect(installs).toBe(1);
    expect(lines.at(-1)).toBe('Done. Next: npm start   then open http://localhost:5173');
  });

  it('never overwrites .env.local without --force', async () => {
    writeFileSync(join(dir, '.env.local'), 'MINE=1\n');
    await expect(run(['--key', KEY, '--app', APP])).rejects.toThrow(/already exists.*--force/);
    expect(readFileSync(join(dir, '.env.local'), 'utf8')).toBe('MINE=1\n');
    expect(installs).toBe(0);
    await run(['--key', KEY, '--app', APP, '--force']);
    expect(readFileSync(join(dir, '.env.local'), 'utf8')).toContain(KEY);
  });

  it('rejects a bad key before installing when the SDK is there, and after when it is not', async () => {
    await expect(run(['--key', 'pk_test_abc', '--app', APP])).rejects.toThrow(/isn't a publishable key/);
    expect(installs).toBe(0);
    let loaded = false;
    const later = async () => (loaded ? isPublishableKey : null);
    const install = () => ((loaded = true), true);
    await expect(run(['--key', 'pk_test_0OIl0OIl0OIl0OIl', '--app', APP], { keyCheck: later, install })).rejects.toThrow(/isn't a publishable key/);
    expect(existsSync(join(dir, '.env.local'))).toBe(false);
  });

  it('asks for the values it needs, and refuses the placeholders', async () => {
    await expect(run([])).rejects.toThrow(/Add your publishable key/);
    await expect(run(['--key', 'pk_test_replace_me', '--app', APP])).rejects.toThrow(/Add your publishable key/);
    await expect(run(['--key', KEY])).rejects.toThrow(/Add your app ID/);
    await expect(run(['--key', KEY, '--app', 'app_replace_me'])).rejects.toThrow(/isn't an app ID/);
    expect(installs).toBe(0);
  });

  it('stops on an old Node before anything else', async () => {
    await expect(run(['--key', KEY, '--app', APP], { node: 'v22.9.0' })).rejects.toThrow(/too old/);
    expect(existsSync(join(dir, '.env.local'))).toBe(false);
  });

  it('stops when npm install fails, writing nothing', async () => {
    await expect(run(['--key', KEY, '--app', APP], { install: () => false })).rejects.toThrow(/npm install failed/);
    expect(existsSync(join(dir, '.env.local'))).toBe(false);
  });

  it('sets up the wallet-kit example, which needs no app ID', async () => {
    copyFileSync(join(root, 'examples/sodax-wallet-kit/.env.example'), join(dir, '.env.example'));
    writeFileSync(join(dir, 'package.json'), readFileSync(join(root, 'examples/sodax-wallet-kit/package.json')));
    await run(['--key', KEY]);
    expect(readFileSync(join(dir, '.env.local'), 'utf8')).toContain(`PARTNER_PUBLISHABLE_KEY=${KEY}`);
    expect(lines.at(-1)).toBe('Done. Next: npm run dev   then open http://localhost:5173');
  });

  it('runs as a command, exiting 1 with a one-line reason', () => {
    const r = spawnSync(process.execPath, [join(root, 'scripts/setup.mjs'), '--key', 'pk_test_abc', '--app', APP, '--bogus'], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, npm_config_user_agent: '' },
    });
    expect(r.status).toBe(1);
    expect(r.stderr.trim()).toMatch(/^Unknown option --bogus\./);
    expect(existsSync(join(dir, '.env.local'))).toBe(false);
  });
});
