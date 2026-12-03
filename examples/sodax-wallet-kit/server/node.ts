// The stand-ins (./stand-in.ts) on the local servers: `npm run dev` and `vite preview` (vite.config.ts).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { answerStandIn, type Partner } from './stand-in.ts';

/** Connect-style middleware: answers the stand-ins' addresses and passes every other request on. */
export function standInMiddleware(defaults: readonly Partner[], { wait = true } = {}) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const header = (name: string) => {
      const v = req.headers[name];
      return Array.isArray(v) ? v.join(name === 'cookie' ? '; ' : ', ') : (v ?? null);
    };
    let url: URL;
    try {
      // The local servers speak plain http; the Host header is the address the browser used.
      url = new URL(req.url ?? '/', `http://${header('host') ?? 'localhost'}`);
    } catch {
      return next();
    }
    const answer = answerStandIn({ method: req.method ?? 'GET', url, headers: { get: header } }, defaults);
    if (!answer) return next();
    const send = () => {
      res.statusCode = answer.status;
      for (const [k, v] of Object.entries(answer.headers)) res.setHeader(k, v);
      res.end(answer.body);
    };
    if (wait && answer.wait) setTimeout(send, answer.wait);
    else send();
  };
}
