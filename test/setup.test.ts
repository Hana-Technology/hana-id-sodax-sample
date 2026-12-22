import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPublishableKey } from '@hana-id/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  SetupError,
  engineMinimum,
  envFileProblems,
  fillEnv,
  isAppId,
  loadKeyCheck,
  looksLikePublishableKey,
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

  it("pre-checks with exactly the SDK's rule", () => {
    const samples = [KEY, 'pk_live_9fJk2mNpQrStUvWxYz', 'pk_test_abc', 'pk_test_0OIl0OIl0OIl0OIl', `pk_test_${'a'.repeat(64)}`,
      `pk_test_${'a'.repeat(65)}`, 'pk_prod_9fJk2mNpQrStUvWxYz', ' pk_test_9fJk2mNpQrStUvWxYz', 'sk_test_9fJk2mNpQrStUvWxYz'];
    for (const k of samples) expect(looksLikePublishableKey(k), k).toBe(isPublishableKey(k));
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
    // A value is written as is, `$` patterns included.
    expect(fillEnv('VITE_HANA_PUBLISHABLE_KEY=x\nHANA_APP_ID=y\n', { key: "$&$'", app: '$1' }).text).toBe(
      "VITE_HANA_PUBLISHABLE_KEY=$&$'\nHANA_APP_ID=$1\n",
    );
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
    expect(env).toMatch(/^HANA_IDENTITY_PINS=[\w-]{43},[\w-]{43}$/m);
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

  describe('with a filled-in .env.local', () => {
    const file = () => join(dir, '.env.local');
    const FILLED = `VITE_HANA_PUBLISHABLE_KEY=${KEY}\nVITE_HANA_ENVIRONMENT=sandbox-dev\nHANA_APP_ID=${APP}\nHANA_IDENTITY_PINS=${'a'.repeat(43)},${'b'.repeat(43)}\n`;

    it('checks it, installs and says what is next, leaving the file as it is and printing no value', async () => {
      writeFileSync(file(), FILLED);
      const before = statSync(file()).mtimeMs;
      await run([]);
      expect(installs).toBe(1);
      expect(readFileSync(file(), 'utf8')).toBe(FILLED);
      expect(statSync(file()).mtimeMs).toBe(before);
      expect(lines).toEqual(['Your .env.local looks right. Installing packages (npm install)…', 'Done. Next: npm start   then open http://localhost:5173']);
    });

    it('names each wrong setting without its value, and installs nothing', async () => {
      const wrong = 'VITE_HANA_PUBLISHABLE_KEY=pk_oops_1\nVITE_HANA_ENVIRONMENT=elsewhere\nHANA_APP_ID=pk_oops_2\n';
      writeFileSync(file(), wrong);
      const err = (await run([]).catch((e: unknown) => e)) as Error;
      expect(err).toBeInstanceOf(SetupError);
      expect(err.message.split('\n')).toEqual([
        "VITE_HANA_PUBLISHABLE_KEY in .env.local isn't a publishable key (pk_test_…). Copy it again from Journear's email.",
        "HANA_APP_ID in .env.local isn't an app ID (app_…). Copy it again from Journear's email.",
        'HANA_IDENTITY_PINS in .env.local is missing or wrong. Copy that line from .env.example.',
        'VITE_HANA_ENVIRONMENT in .env.local must be sandbox-dev.',
      ]);
      expect(err.message + lines.join()).not.toMatch(/oops|elsewhere/);
      expect(installs).toBe(0);
      expect(readFileSync(file(), 'utf8')).toBe(wrong);
    });

    it('refuses .env.example copied as it is, and an empty file', async () => {
      copyFileSync(join(root, '.env.example'), file());
      await expect(run([])).rejects.toThrow(/isn't a publishable key[^]*isn't an app ID/);
      writeFileSync(file(), '');
      await expect(run([])).rejects.toThrow(/isn't a publishable key/);
      expect(installs).toBe(0);
    });

    it('reads quotes, spaces, comments and Windows line ends as the app does; the environment may be left out', () => {
      const example = readFileSync(join(root, '.env.example'), 'utf8');
      expect(envFileProblems(`# mine\r\nVITE_HANA_PUBLISHABLE_KEY="${KEY}"\r\nHANA_APP_ID = ${APP} # the app\r\nHANA_IDENTITY_PINS=jwks-only\r\n`, example)).toEqual([]);
    });

    it("has the installed SDK's check as the final word, and stops when npm install fails", async () => {
      writeFileSync(file(), FILLED);
      await expect(run([], { keyCheck: async () => () => false })).rejects.toThrow(/isn't a publishable key/);
      await expect(run([], { install: () => false })).rejects.toThrow(/npm install failed/);
      expect(lines.some((l) => l.startsWith('Done'))).toBe(false);
      expect(readFileSync(file(), 'utf8')).toBe(FILLED);
    });

    it('refuses a link or a folder', async () => {
      writeFileSync(join(dir, 'elsewhere'), FILLED);
      symlinkSync(join(dir, 'elsewhere'), file());
      await expect(run([])).rejects.toThrow(/\.env\.local is a link/);
      unlinkSync(file());
      mkdirSync(file());
      await expect(run([])).rejects.toThrow(/\.env\.local isn't a file/);
      expect(installs).toBe(0);
    });

    it('still asks for the key with --force alone or --app alone, and keeps the file', async () => {
      writeFileSync(file(), FILLED);
      for (const argv of [['--force'], ['--app', APP]]) await expect(run(argv)).rejects.toThrow(/Add your publishable key/);
      expect(readFileSync(file(), 'utf8')).toBe(FILLED);
    });

    it('works in the wallet-kit example too', async () => {
      copyFileSync(join(root, 'examples/sodax-wallet-kit/.env.example'), join(dir, '.env.example'));
      writeFileSync(join(dir, 'package.json'), readFileSync(join(root, 'examples/sodax-wallet-kit/package.json')));
      writeFileSync(file(), `PARTNER_PUBLISHABLE_KEY=${KEY}\nVITE_HANA_ENV=elsewhere\n`);
      await expect(run([])).rejects.toThrow(/^VITE_HANA_ENV in \.env\.local must be sandbox-dev\.$/);
      writeFileSync(file(), `PARTNER_PUBLISHABLE_KEY=${KEY}\nVITE_HANA_ENV=sandbox-dev\n`);
      await run([]);
      expect(lines.at(-1)).toBe('Done. Next: npm run dev   then open http://localhost:5173');
    });
  });

  it('rejects a bad key before installing, even on a fresh clone, with the rule in the message', async () => {
    const fresh = async () => null;
    await expect(run(['--key', 'pk_test_abc', '--app', APP], { keyCheck: fresh })).rejects.toThrow(
      /isn't a publishable key: it is pk_test_ or pk_live_ then 16–64 base58 characters/,
    );
    await expect(run(['--key', 'pk_test_0OIl0OIl0OIl0OIl', '--app', APP], { keyCheck: fresh })).rejects.toThrow(/isn't a publishable key/);
    expect(installs).toBe(0);
  });

  it("keeps the installed SDK's check as the final word", async () => {
    let loaded = false;
    const later = async () => (loaded ? () => false : null);
    const install = () => ((loaded = true), true);
    await expect(run(['--key', KEY, '--app', APP], { keyCheck: later, install })).rejects.toThrow(/isn't a publishable key/);
    expect(existsSync(join(dir, '.env.local'))).toBe(false);
  });

  it('refuses a linked .env.local, even with --force, and leaves the target alone', async () => {
    const target = join(dir, 'elsewhere');
    writeFileSync(target, 'THEIRS=1\n');
    symlinkSync(target, join(dir, '.env.local'));
    await expect(run(['--key', KEY, '--app', APP])).rejects.toThrow(/\.env\.local is a link/);
    await expect(run(['--key', KEY, '--app', APP, '--force'])).rejects.toThrow(/\.env\.local is a link/);
    expect(readFileSync(target, 'utf8')).toBe('THEIRS=1\n');
    expect(installs).toBe(0);
  });

  it('refuses a .env.local that turns up during npm install, unless --force', async () => {
    const install = () => (writeFileSync(join(dir, '.env.local'), 'MINE=1\n'), true);
    await expect(run(['--key', KEY, '--app', APP], { install })).rejects.toThrow(/already exists/);
    expect(readFileSync(join(dir, '.env.local'), 'utf8')).toBe('MINE=1\n');
    unlinkSync(join(dir, '.env.local'));
    await run(['--key', KEY, '--app', APP, '--force'], { install });
    expect(readFileSync(join(dir, '.env.local'), 'utf8')).toContain(KEY);
    expect(lstatSync(join(dir, '.env.local')).mode & 0o777).toBe(0o600);
  });

  it("says to run it in the sample's folder, not a raw error", async () => {
    rmSync(join(dir, '.env.example'));
    await expect(run(['--key', KEY, '--app', APP])).rejects.toThrow(/^Run this in the sample's folder/);
    rmSync(join(dir, 'package.json'));
    await expect(run(['--key', KEY, '--app', APP])).rejects.toThrow(SetupError);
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
