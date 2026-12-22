import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { BACKEND_PORT, PAGE_PORT, portsInUse, portsInUseLine } from '../scripts/ports.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const servers: Server[] = [];

/** Listens on `host`; port 0 picks a free one. Rejects when it can't. */
function hold(host: string, port = 0): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen({ port, host }, () => {
      servers.push(s);
      resolve((s.address() as { port: number }).port);
    });
  });
}
const release = () => Promise.all(servers.splice(0).map((s) => new Promise((done) => s.close(done))));
afterEach(release);

describe('npm start: the ports it needs', () => {
  it('sees a port held on IPv4, on IPv6, or on every address', async () => {
    for (const host of ['127.0.0.1', '::1', '0.0.0.0', '::']) {
      const port = await hold(host);
      expect(await portsInUse([port]), host).toEqual([port]);
      await release();
      expect(await portsInUse([port]), `${host}, released`).toEqual([]);
    }
  });

  it('leaves the other program running', async () => {
    const port = await hold('127.0.0.1');
    await portsInUse([port]);
    expect(servers[0]?.listening).toBe(true);
    expect(await portsInUse([port])).toEqual([port]);
  });

  it('names the port, or both, in one line', () => {
    expect(portsInUseLine([5173])).toBe('Port 5173 is already in use. Stop the other program, then run npm start again.');
    expect(portsInUseLine([5173, 8787])).toBe('Ports 5173 and 8787 are already in use. Stop the other program, then run npm start again.');
  });

  it('checks the ports the page and the backend really use', () => {
    expect(readFileSync(`${root}vite.config.ts`, 'utf8')).toContain(`port: ${PAGE_PORT},`);
    expect(readFileSync(`${root}server/index.ts`, 'utf8')).toContain('process.env.PORT ?? 8787');
    expect(BACKEND_PORT).toBe(Number(process.env.PORT ?? 8787));
  });

  it('stops with that line before it starts anything', async () => {
    // The backend's port is one held here; the page's may be held by a program of yours, and is then named too.
    const port = await hold('127.0.0.1');
    const child = spawn(process.execPath, [`${root}scripts/start.mjs`], { cwd: root, env: { ...process.env, PORT: String(port) }, timeout: 20_000 });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += String(d)));
    child.stderr.on('data', (d) => (err += String(d)));
    const code = await new Promise((done) => child.on('close', done));
    expect(code).toBe(1);
    expect(err.trim()).toMatch(new RegExp(`^Ports? (5173 and )?${port} (is|are) already in use\\. Stop the other program, then run npm start again\\.$`));
    expect(out).toBe('');
  }, 25_000);
});
