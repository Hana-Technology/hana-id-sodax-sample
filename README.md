# Hana ID × Sodax integration sample

A small web app that shows, step by step, how a partner adds **Hana ID** (embedded wallets from a Google or email
sign-in) to their own app and uses those wallets with the **Sodax SDK**. It runs on test networks only.

It is written the way a partner would write it: Vite, React 18 and TypeScript, plain npm, the Hana SDK installed from
the tarballs Hana hands over, and only what Hana's partner documentation describes.

| Step | Page | What it shows |
|---|---|---|
| 1 | Connect | `HanaProvider`, sign in with Google or email, sign-in progress and cancel, session restore on reload, log out |
| 2 | Wallet | The user's EVM and Stellar addresses, testnet balances, the Support ID |
| 3 | Sign | `personal_sign`, a Base Sepolia transaction (`eth_signTransaction`, optional broadcast), a Stellar message, each through Hana's approval window |
| 4 | Identity token | `useIdentityToken()`, its claims (decoded for display), and a backend (`server/`) that verifies it |
| 5 | Sodax swap | A Sodax quote and swap intent (ETH on Base to XLM on Stellar, between the user's two Hana wallets), signed with Hana's Sodax wallet provider |

Every action sits next to the code that runs it, and the SDK calls live in small modules you can lift into your own
app: `src/hana/` (Hana), `src/identity/` and `server/` (identity token), `src/sodax/` (Sodax).

> **Test networks only.** Hana's test keys (`pk_test_…`) come from the NEAR testnet MPC and are disposable until Hana's
> address freeze. Never send real funds to these wallets.

## Prerequisites

- Node 22 or later and npm.
- Chrome, Edge, Firefox or Safari (recent versions), with pop-ups allowed for `http://localhost:5173`.
- A Hana test app on `sandbox-dev` whose allowed origins include `http://localhost:5173` (below).

## Get a publishable key

Hana's partner guide is `docs/integration.md` (Hana sends it with the SDK); sections 1 and 5 cover this.

1. Sign in to the Hana partner portal for sandbox-dev:
   <https://hana-id-console-sandbox-dev.tingtc.workers.dev>. (During the pilot Hana may create the app for you
   instead; then ask Hana for the values below.)
2. Create a **test** app (or open yours) and note:
   - its **publishable key**, `pk_test_…`: public by design, it ships in your page;
   - its **app id**, `app_…`: your backend checks identity tokens against it;
   - the identity token key **thumbprints** Hana confirms with you, if you pin them (recommended for anything of
     value).
3. Add `http://localhost:5173` to the app's **allowed origins**, exactly (scheme, host and port, no path). Origin
   changes are guarded: the portal asks you to confirm, and a new origin takes effect after a delay (about 60 seconds
   on sandbox-dev, 24 hours in production) once it is announced. Removing an origin takes effect at once and signs out
   the users who signed in there.
4. Use Hana's shared Google client (the default, nothing to set up in Google Cloud). Email sign-in is turned on per app
   by Hana; until it is, "Continue with email" answers `login_method_unavailable`.

The page only works on an allowed origin. On any other origin Hana's vault stays silent, and after about 10 seconds
the Connect page shows `vault_unavailable` with reason `no_answer`. That is also why the dev server refuses to start
on another port (`strictPort`): if something else holds 5173, free the port rather than letting Vite pick 5174.

## Install and run

```sh
cp .env.example .env.local      # then put your pk_test_ key (and app id) in it
npm install                     # installs the Hana SDK from vendor/*.tgz
npm run dev                     # http://localhost:5173
npm run server                  # second terminal: the identity token backend on 127.0.0.1:8787
```

Other commands:

```sh
npm run typecheck               # page, server and tests
npm test                        # unit tests (no network): config, errors, Support ID, token decoding, the backend
npm run build                   # production build into dist/
```

`.env.local` is gitignored. It holds:

| Variable | Used by | What |
|---|---|---|
| `VITE_HANA_PUBLISHABLE_KEY` | page | Your `pk_test_…` key |
| `VITE_HANA_ENVIRONMENT` | page | `sandbox-dev` (NEAR testnet), the only environment SDK 0.2.0 ships |
| `VITE_BASE_SEPOLIA_RPC` | page | Optional: your own Base Sepolia RPC |
| `HANA_APP_ID` | server | Your `app_…` id. It is the token's `aud`, not the publishable key |
| `HANA_IDENTITY_ISSUER` | server | `https://hana-id-api-sandbox-dev.tingtc.workers.dev/v1/identity` on sandbox-dev |
| `HANA_IDENTITY_PINS` | server | Optional, comma-separated key thumbprints |

## The Hana SDK in `vendor/`

The `@hana-id/*` packages aren't on a registry yet, so Hana sends tarballs of one release and you commit them:

```
vendor/hana-id-core-0.2.0.tgz     always (the others depend on it)
vendor/hana-id-web-0.2.0.tgz      createHana, the EIP-1193 provider, the Stellar signer
vendor/hana-id-react-0.2.0.tgz    HanaProvider, useHana, useWallet, useIdentityToken
vendor/hana-id-sodax-0.2.0.tgz    the Sodax wallet providers
vendor/SHA256SUMS                 check with: (cd vendor && shasum -a 256 -c SHA256SUMS)
```

`package.json` depends on them by path (`"@hana-id/web": "file:vendor/hana-id-web-0.2.0.tgz"`), so every install gets
the same bytes. Install all four together: `@hana-id/web` and `@hana-id/sodax` depend on `@hana-id/core`, and npm would
otherwise look for it on the registry.

These are SDK **0.2.0**, packed from Hana's `develop` branch. TODO: upgrade to 0.3.0 when Hana releases it; it adds
`requestEmailSharing()` (the user's opt-in verified email in the identity token), which step 4 should then show.

## How the pages map to Hana's partner guide

| Page | `docs/integration.md` |
|---|---|
| Connect | 1 "Get an app", 3 "Create the client", 4 "Log in, log out" (email login, sessions), 10 "React" |
| Wallet | 3 (`hana.addresses`), 4 "Support ID", 12 "Test and live keys" |
| Sign | 8 "Signing" (EVM, Stellar), 5 (popups and clicks) |
| Identity token | 15 "Identity token (your backend)"; `server/verify.ts` is its "Verify it (Node, jose)" code |
| Sodax swap | 11 "Sodax adapter", 12 (why a test key stops at mainnet) |
| Every error box | 13 "Errors" and "Getting help": the error code, `data.reason`, the API request ID (`error.requestId`) and the Support ID, with a "Copy details for support" button |

Three things the guide asks of every page, which this sample follows:

- **Call `login()` and every signing method directly in the click handler**, before any `await`, so the browser lets
  Hana open its window. Anything slow (nonce and fees, a Sodax quote, building the swap) happens before the click.
- **Keep Hana's 320×72 px button (bottom right) uncovered**: it appears when a browser blocks the window.
- **Allow the vault in your CSP** if you set one: `frame-src https://hana-id-vault-sandbox-dev.tingtc.workers.dev`,
  plus your RPCs, Horizon and Sodax's API in `connect-src`. The dev server sets no CSP.

## The Sodax part

Sodax runs on **mainnet only**: its hub is Sonic mainnet and every spoke (Base, Arbitrum, Stellar, …) is a mainnet
deployment. There is no Sodax testnet. Hana's test keys, on the other hand, refuse to sign anything a mainnet would
accept. So no Sodax swap can complete with this sample, and the page is built to show exactly how far it gets:

1. **Quote** (works): `sodax.swaps.getQuote` for ETH on Base to XLM on Stellar. Read-only, real mainnet prices.
2. **Build the swap** (works): `sodax.swaps.createIntent({ raw: true, … })` with the user's Hana EVM address as the
   payer and their Hana Stellar address as the receiver. Sodax returns the exact transaction to send (a call to its
   asset manager on Base, with the ETH as value). It is built before the click, so the click can open Hana's window.
3. **Sign with Hana** (stops, by design): the transaction goes to `createSodaxEvmProvider(client, { chainId: 8453 })`,
   Hana's `IEvmWalletProvider` for Base. With a test key Hana refuses with `4100`, reason `mainnet_not_allowed`, and
   the page explains that this is expected. With a live key (`pk_live_`, after Hana's mainnet launch) the same call
   opens Hana's approval window, and `sodax.swaps.swap({ raw: false, walletProvider })` runs the whole swap.
4. **The same provider on testnet** (works, needs test ETH): Hana's Sodax provider bound to Base Sepolia sends a 0 ETH
   transfer to the user's own address and waits for the receipt, the two calls Sodax makes on an EVM spoke. Get Base
   Sepolia ETH from one of the faucets Base lists.

Base mainnet (8453) is in `createHana`'s `evm.chains` only so the Sodax provider can be bound to it; Base Sepolia is
the default chain.

Notes for Sodax integrators:

- `@sodax/sdk` expects Node's `Buffer` in the browser; `src/sodax/polyfills.ts` sets it before the SDK loads.
- The Sodax SDK is large (it covers every Sodax chain), so the Sodax page is loaded on first visit
  (`React.lazy`), keeping the rest of the app light.
- `@hana-id/sodax` needs `@sodax/types` as a peer. Install the exact version your `@sodax/sdk` depends on (2.2.0 for
  `@sodax/sdk` 2.2.0), so there is one copy of the Sodax types.

## Design

The colours are derived from Sodax's public palette: the CSS custom properties served by
<https://sodax.com> (cherry-soda `#a55c55`, cherry-dark `#964d48`, cherry-brighter `#e3bebb`, yellow-soda `#ffd92f`,
espresso `#483434`, charcoal `#1d1414`, almost-white `#f8f3f3`, clay `#6b5c5b`), adjusted where needed for WCAG AA
contrast, with light and dark themes following the system setting. This is a Hana ID sample, not a Sodax product: it
uses no Sodax logo or wordmark (TODO for the Sodax team: supply logo assets and usage terms if you want them shown).
Type is Schibsted Grotesk and JetBrains Mono, icons are Phosphor, all installed from npm (no CDN).

## Layout

```
src/
  main.tsx              HanaProvider at the root
  hana/                 config (key, environment, chains), errors, EVM and Stellar helpers, a hook for Hana events
  identity/             token decoding for display, the Support ID from `sub`, the call to the backend
  sodax/                the Sodax instance, quote and intent building, Hana's Sodax providers, the Buffer polyfill
  pages/                one file per step
  ui/                   presentational pieces (panels, code blocks, notices, copy buttons)
server/                 the identity token backend (Node, jose): verify.ts, app.ts, index.ts
test/                   unit tests (vitest)
vendor/                 the Hana SDK tarballs
```
