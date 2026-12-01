import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Journear Passport's SDK is replaced by test/fake-hana.ts through an alias rather than `vi.mock`: Vitest can hand the
// real module to one of two identical dynamic imports made at the same time from one file (as React StrictMode's two
// mounts of the add-on do), and an alias can't be raced.
const fake = fileURLToPath(new URL('./test/fake-hana.ts', import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@hana-id\/web\/stellar-wallets-kit$/, replacement: fake },
      { find: /^@hana-id\/web$/, replacement: fake },
    ],
  },
  test: {
    environment: 'happy-dom',
    include: ['test/**/*.test.{ts,tsx}'],
    // The kit's singletons (Stellar service, its persisted store) are per page: one file, one page.
    fileParallelism: false,
    // CommonJS packages the Stellar Wallets Kit imports by name; Vite's interop handles them when inlined.
    server: { deps: { inline: [/@creit\.tech\/stellar-wallets-kit/, /@sodax\/wallet-sdk-react/] } },
  },
});
