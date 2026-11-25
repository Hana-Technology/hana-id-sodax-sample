import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';

// http://localhost:5175 must be one of the partner app's allowed origins (README). strictPort: fail rather than move
// to an origin Journear Passport doesn't know.
const PORT = 5175;

/**
 * Stands in for Sodax's partner configuration service (`GET {api}/swaps/widget/config/{appId}`), with two more fields
 * per partner: `journear: { socialLogin, publishableKey }`. It answers after a short wait, as a real fetch does after
 * the widget has mounted. `POST /__demo/switch` flips the switch (the demo's stand-in for Sodax's portal).
 */
function partnerConfig(env: Record<string, string>): Plugin {
  let socialLogin = (env.PARTNER_SOCIAL_LOGIN ?? 'on') !== 'off';
  const publishableKey = env.PARTNER_PUBLISHABLE_KEY ?? '';
  return {
    name: 'partner-config',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        if (req.method === 'POST' && url.pathname === '/__demo/switch') {
          socialLogin = !socialLogin;
          res.statusCode = 204;
          res.end();
          return;
        }
        const m = /^\/swaps\/widget\/config\/([^/]+)$/.exec(url.pathname);
        if (req.method !== 'GET' || !m?.[1]) return next();
        const appId = decodeURIComponent(m[1]);
        setTimeout(() => {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ appId, feeBps: 10, feeReceiver: '0x0000000000000000000000000000000000000001', journear: { socialLogin, publishableKey } }));
        }, 800);
      });
    },
  };
}

const stub = (name: string) => fileURLToPath(new URL(`./src/stubs/${name}.ts`, import.meta.url));

export default defineConfig(({ mode }) => ({
  plugins: [react(), partnerConfig(loadEnv(mode, process.cwd(), ''))],
  resolve: {
    alias: {
      crypto: stub('crypto'),
      stream: stub('stream'),
      // wagmi/chains is `export * from 'viem/chains'`; importing it directly keeps the chain list's initialisation
      // ahead of Sodax's module-level chain array when the bundler wraps viem's chains.
      'wagmi/chains': 'viem/chains',
    },
  },
  server: { port: PORT, strictPort: true },
  preview: { port: PORT, strictPort: true },
}));
