import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));

describe('npm run server with a setting missing', () => {
  it.each([
    ['the placeholder app ID', { HANA_APP_ID: 'app_replace_me' }, 'HANA_APP_ID is still app_replace_me'],
    ['no app ID', { HANA_APP_ID: '' }, 'HANA_APP_ID is not set'],
    ['no pins', { HANA_APP_ID: 'app_9fJk2mNpQr', HANA_IDENTITY_PINS: '' }, 'HANA_IDENTITY_PINS is not set'],
  ])('refuses to start with %s, and names the fix in one line', (_, env, line) => {
    const r = spawnSync(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
      cwd: root,
      env: { ...process.env, PORT: '0', ...env },
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(r.status).toBe(1);
    expect(r.stderr.trim().split('\n')).toHaveLength(1);
    expect(r.stderr).toContain(line);
    expect(r.stderr).toContain('.env.local');
    expect(r.stdout).not.toContain('Sample backend on');
  });
});
