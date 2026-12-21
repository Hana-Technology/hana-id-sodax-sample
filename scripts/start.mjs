// `npm start`: the backend (`npm run server`), then the page (`npm run dev`), in one terminal. One Ctrl-C stops both,
// and if one of them stops, so does the other. The page starts once the backend is up, so a backend that refuses to
// start (for example HANA_APP_ID still app_replace_me) stops here with its one-line reason. No dependencies.
import { spawn } from 'node:child_process';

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
/** @param {number} code */
function stopAll(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const c of children) if (c.exitCode === null && c.signalCode === null) c.kill('SIGTERM');
}

/** @param {import('node:child_process').ChildProcess} child */
function watch(child) {
  children.push(child);
  child.on('exit', (code, signal) => stopAll(code ?? (signal === 'SIGINT' || signal === 'SIGTERM' ? 0 : 1)));
  child.on('error', () => stopAll(1));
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

for (const sig of /** @type {const} */ (['SIGINT', 'SIGTERM'])) process.on(sig, () => stopAll(0));
