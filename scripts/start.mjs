// `npm start`: checks that both ports are free (ports.mjs), then runs the backend (`npm run server`), then the page (`npm run dev`), in one terminal. One Ctrl-C stops both,
// and if one of them stops, so does the other. A second Ctrl-C stops at once. The page starts once the backend is up, so a backend that refuses to
// start (for example HANA_APP_ID still app_replace_me) stops here with its one-line reason. No dependencies.
import { spawn, spawnSync } from 'node:child_process';
import { BACKEND_PORT, PAGE_PORT, portsInUse, portsInUseLine } from './ports.mjs';

const READY = 'Sample backend on';
const npmCli = process.env.npm_execpath;

/**
 * Runs `npm run <name>` the way npm ran us (works on Windows too); plain `npm` otherwise.
 * @param {string} name
 * @param {import('node:child_process').StdioOptions} stdio
 */
function run(name, stdio) {
  return npmCli && /\.c?js$/.test(npmCli)
    ? spawn(process.execPath, [npmCli, 'run', '--silent', name], { stdio })
    : spawn('npm', ['run', '--silent', name], { stdio, shell: process.platform === 'win32' });
}

/** @type {import('node:child_process').ChildProcess[]} */
const children = [];
let stopping = false;

/** @param {import('node:child_process').ChildProcess} c */
const running = (c) => c.exitCode === null && c.signalCode === null;

/**
 * Stops a child and everything under it. On Windows, killing npm alone would leave tsx or vite running, so the whole
 * tree goes (taskkill /T, which can't be asked nicely: /F).
 * @param {import('node:child_process').ChildProcess} c
 * @param {boolean} force
 */
function kill(c, force) {
  if (!running(c) || c.pid === undefined) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(c.pid)], { stdio: 'ignore' });
  else c.kill(force ? 'SIGKILL' : 'SIGTERM');
}

/** @param {number} code */
function stopAll(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const c of children) kill(c, false);
  // A child that ignores SIGTERM is stopped for good after 5 s.
  setTimeout(() => {
    for (const c of children) kill(c, true);
  }, 5_000).unref();
}

/** @param {import('node:child_process').ChildProcess} child */
function watch(child) {
  children.push(child);
  child.on('exit', (code, signal) => stopAll(code ?? (signal === 'SIGINT' || signal === 'SIGTERM' ? 0 : 1)));
  child.on('error', () => stopAll(1));
}

const busy = await portsInUse([PAGE_PORT, BACKEND_PORT]);
if (busy.length) {
  console.error(portsInUseLine(busy));
  process.exit(1);
}

const server = run('server', ['inherit', 'pipe', 'inherit']);
watch(server);
let pageStarted = false;
function startPage() {
  if (pageStarted || stopping) return;
  pageStarted = true;
  watch(run('dev', 'inherit'));
}
let seen = '';
server.stdout?.on('data', (chunk) => {
  process.stdout.write(chunk);
  if (!pageStarted && (seen += String(chunk)).includes(READY)) startPage();
});
// Start the page anyway if the backend is slow to say it is up.
setTimeout(startPage, 15_000).unref();

for (const sig of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
  process.on(sig, () => {
    if (!stopping) return stopAll(0);
    // The second Ctrl-C: stop everything now.
    for (const c of children) kill(c, true);
    process.exit(130);
  });
}
