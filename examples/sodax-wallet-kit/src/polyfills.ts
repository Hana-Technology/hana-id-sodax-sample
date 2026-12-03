// Sodax's wallet kit and its chain libraries expect Node's Buffer as a global. Import this module first.
import { Buffer } from 'buffer';

const g = globalThis as { Buffer?: unknown; global?: unknown };
g.Buffer ??= Buffer;
g.global ??= globalThis;
const p = globalThis as { process?: unknown };
p.process ??= { env: {}, browser: true, version: '', versions: {}, nextTick: (f: () => void) => queueMicrotask(f) };
