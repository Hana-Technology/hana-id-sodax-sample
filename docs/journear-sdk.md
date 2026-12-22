# The Journear SDK in this repository

> **Not yet:** 0.10.1 isn't on npm. Until it is, this repository installs a test build of 0.10.0 from `vendor/`
> ([the steps](sdk-0.10.0-upgrade.md)).

The four `@hana-id/*` packages come from npm, at exactly **0.10.1**. `npm install` installs them.

| Package | What it gives you |
|---|---|
| `@hana-id/core` | What the others share, and the NEAR borsh codec (`@hana-id/core/near`) |
| `@hana-id/web` | `createHana`, the EIP-1193 provider, the Stellar and NEAR signers, gas-free EVM actions (`hana.evm`) |
| `@hana-id/react` | `HanaProvider`, `useHana`, `useWallet`, `useIdentityToken`, `useEmailSharing`, `useMainnetDemo` |
| `@hana-id/sodax` | The Sodax wallet providers. It needs the `@sodax/types` your `@sodax/sdk` pins (2.4.0 here) |

In your own app:

```sh
npm install @hana-id/core @hana-id/web @hana-id/react @hana-id/sodax @sodax/types@2.4.0
```

**To upgrade:** move all the `@hana-id/*` packages to the same version, run `npm install`, and start once with
`npm run dev -- --force`. Without `--force`, Vite can keep serving the old SDK.

**What changed in each version:** Journear's guide, [Release notes](https://github.com/Hana-Technology/hana-id/blob/develop/docs/integration.md#release-notes).

## What this sample does its own way

- **It says "Signing in…" itself.** The session chip is a status element, so the SDK's own announcement for screen
  readers is off (`announce: false` in `src/hana/config.ts`).
- **It opens Journear's windows only in the user's click**, as the guide asks.
- **It pins the Sodax SDK** at `@sodax/sdk` 2.4.0. Test a swap and a bridge again before you move to another version.

## Dependency warnings

GitHub's dependency warnings for this folder all come through `@sodax/sdk` (its Solana, Injective, PancakeSwap and
Stellar libraries), not through the Journear SDK, which needs only four small libraries. `package.json` raises the ones
that have a fixed release the packages using them can take, with `overrides` (checked 2026-12-03; `npm ci`, the tests,
the type check and the build pass with them): `axios@^1.0.0` → 1.21.1 (proxy, redirect and prototype-pollution
advisories, most only in Node), `bn.js@^5.0.0` → 5.2.5 (an infinite loop), `ws@^7.0.0` → 7.5.14 and `ws@^8.0.0` → 8.23.0
(memory exhaustion; Node only, browsers use their own WebSocket), all in the same major version, and `toml` → 5.0.1
(prototype pollution and denial of service), and `jayson@^4.0.0` → 5.0.0, which drops `stream-json` (prototype pollution
and slow parsing; Node only, not in the built page; jayson 5's browser client, the part `@solana/web3.js` uses, is the
same apart from how it makes request ids). `toml` moves from 3 to 5, a new major version: `parse()` works the same (the
new one refuses integers too large for JavaScript), and nothing here parses TOML. `vite` is 7.3.8: older 7.x let a
request run code on a dev server opened to the network (`--host`).

Code that ships in the page and changes with these overrides, so re-test Sodax's swaps and PancakeSwap amounts: `axios`
1.21.0 → 1.21.1 (the Injective and Cosmos libraries) and `bn.js` 5.2.1 → 5.2.5 (`@pancakeswap/swap-sdk-core`).

These need a change upstream (checked 2026-12-21; details in `examples/sodax-wallet-kit/README.md`): `bigint-buffer`
(no fixed release; the browser uses its plain-JavaScript fallback, not the native code the advisory is about),
`elliptic` 6.6.1 (no fixed release; only Sodax's ICON and Injective libraries sign with it, and Journear Passport's
wallet signs with `@noble/curves`), `uuid` 9.0.1 (fixed only in 11.1.1, two major versions up; `icon-sdk-js` calls only
`v4()`, and the bug is in `v3`/`v5`/`v6` with a buffer), and the Stellar SDK's browser build, which carries its own copies of axios 1.15.0
and toml 3.0.0 that no override reaches (Stellar SDK 16 or later is the fix).
