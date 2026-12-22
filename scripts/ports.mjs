// Whether the ports `npm start` needs are free. Only looks: it never stops another program. No dependencies.
import { connect, createServer } from 'node:net';

/** The page's port: the address the test app allows (vite.config.ts). */
export const PAGE_PORT = 5173;
/** The backend's port, as server/index.ts reads it. */
export const BACKEND_PORT = Number(process.env.PORT ?? 8787);

const HOSTS = ['127.0.0.1', '::1'];

/**
 * Whether something answers on this address.
 * @param {number} port
 * @param {string} host
 * @returns {Promise<boolean>}
 */
function answers(port, host) {
  return new Promise((resolve) => {
    const socket = connect({ port, host });
    const done = (/** @type {boolean} */ yes) => {
      socket.destroy();
      resolve(yes);
    };
    socket.setTimeout(1_000, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/**
 * Whether this address can't be listened on because it is taken. A computer without IPv6 counts as free there.
 * @param {number} port
 * @param {string} host
 * @returns {Promise<boolean>}
 */
function taken(port, host) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', (err) => resolve(/** @type {NodeJS.ErrnoException} */ (err).code === 'EADDRINUSE'));
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(false)));
  });
}

/**
 * The ports of `ports` another program holds, on IPv4 or IPv6. Both checks are needed: on macOS a program listening on
 * every address doesn't stop another from listening on 127.0.0.1, and one that is stuck holds the port without answering.
 * @param {number[]} ports
 * @returns {Promise<number[]>}
 */
export async function portsInUse(ports) {
  const busy = [];
  for (const port of ports) {
    for (const host of HOSTS) {
      if ((await answers(port, host)) || (await taken(port, host))) {
        busy.push(port);
        break;
      }
    }
  }
  return busy;
}

/** @param {number[]} ports */
export const portsInUseLine = (ports) =>
  `${ports.length === 1 ? `Port ${ports[0]} is` : `Ports ${ports.join(' and ')} are`} already in use. Stop the other program, then run npm start again.`;
