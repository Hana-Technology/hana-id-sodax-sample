// The hosted copy: one Cloudflare Worker that serves the built page (`dist/`, its static assets) and answers the
// stand-ins (./stand-in.ts) exactly as the local servers do. It keeps nothing: each visitor's switches are in their
// own browser (the stand-ins' cookie). Entry point: ./index.ts (wrangler.jsonc).
import { SECURITY_HEADERS, answerStandIn, type Partner } from './stand-in.ts';

/** The Worker's bindings: only its static assets (wrangler.jsonc, `assets.binding`). */
export type Env = { ASSETS: { fetch(request: Request): Promise<Response> } };

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function withSecurityHeaders(response: Response): Response {
  const out = new Response(response.body, response);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  return out;
}

export function createWorker(defaults: readonly Partner[], { wait = true } = {}) {
  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const url = new URL(request.url);
      const answer = answerStandIn({ method: request.method, url, headers: request.headers }, defaults);
      if (!answer) return withSecurityHeaders(await env.ASSETS.fetch(request));
      if (wait && answer.wait) await sleep(answer.wait);
      return new Response(answer.body, { status: answer.status, headers: answer.headers });
    },
  };
}
