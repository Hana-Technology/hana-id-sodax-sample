import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { placeholderAppIdProblem } from '../server/app-id.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

describe('npm run server and the placeholder app ID', () => {
  it('names the fix in one line for the placeholder, and passes a real app ID', () => {
    const problem = placeholderAppIdProblem('app_replace_me');
    expect(problem).toMatch(/HANA_APP_ID.*\.env\.local/);
    expect(problem).not.toContain('\n');
    expect(placeholderAppIdProblem(' app_replace_me ')).not.toBeNull();
    expect(placeholderAppIdProblem('app_9fJk2mNpQr')).toBeNull();
  });

  it('refuses to start with it', () => {
    const r = spawnSync(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
      cwd: root,
      env: { ...process.env, HANA_APP_ID: 'app_replace_me', PORT: '0' },
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(r.status).toBe(1);
    expect(r.stderr.trim().split('\n')).toHaveLength(1);
    expect(r.stderr).toContain('HANA_APP_ID is still app_replace_me');
    expect(r.stdout).not.toContain('Sample backend on');
  });
});
