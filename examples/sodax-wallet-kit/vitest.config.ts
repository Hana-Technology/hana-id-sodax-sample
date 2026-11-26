import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'happy-dom',
    include: ['test/**/*.test.{ts,tsx}'],
    // The kit's singletons (Stellar service, its persisted store) are per page: one file, one page.
    fileParallelism: false,
    // CommonJS packages the Stellar Wallets Kit imports by name; Vite's interop handles them when inlined.
    server: { deps: { inline: [/@creit\.tech\/stellar-wallets-kit/, /@sodax\/wallet-sdk-react/] } },
  },
});
