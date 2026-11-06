# Hana ID × Sodax integration sample

A small web app that shows, step by step, how a partner adds **Hana ID** (embedded wallets from a Google or email
sign-in) to their own app and uses those wallets with the **Sodax SDK**: a cross-chain swap between Base and Stellar,
either way, from one of the user's Hana wallets to the other.

It is written the way a partner would write it: Vite, React 18 and TypeScript, plain npm, the Hana SDK installed from
the tarballs Hana hands over, and only what Hana's partner documentation describes.

| Step | Page | What it shows |
|---|---|---|
| 1 | Connect | `HanaProvider`, sign in with Google or email, sign-in progress and cancel, session restore on reload, log out |
| 2 | Wallet | The user's EVM and Stellar addresses, testnet balances, the same wallets' mainnet balances, the Support ID |
| 3 | Sign | `personal_sign`, a Base Sepolia transaction (`eth_signTransaction`, optional broadcast), a Stellar message, each through Hana's approval window |
| 4 | Identity token | `useIdentityToken()`, its claims (decoded for display), and a backend (`server/`) that verifies it |
| 5 | Balances | ETH, USDC, EURC on Base and XLM, USDC, EURC on Stellar (mainnet), USD values, Stellar trustlines and "Add USDC trustline" |
| 6 | Sodax swap | Base → Stellar or Stellar → Base: live quote, "Max $9", ERC-20 approval, the built intent, Hana's signature, Sodax's status, and the balances updating when the output lands |

Every action sits next to the code that runs it, and the SDK calls live in small modules you can lift into your own
app: `src/hana/` (Hana), `src/identity/` and `server/` (identity token), `src/sodax/` (Sodax), `src/balances/`
(balances and prices).

> **Test networks, plus one capped mainnet demo.** Hana's test keys (`pk_test_…`) come from the NEAR testnet MPC and
> are disposable until Hana's address freeze. Sodax has no testnet, so steps 5 and 6 use **Base and Stellar mainnet**
> under Hana's sandbox "mainnet demo" exception (below, on for this sample's app): real funds on test custody.
> Keep less than $10 in the wallet.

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

The page only works on an allowed origin. On any other origin Hana's vault stays silent, and after about 3 seconds
the Connect page shows `vault_unavailable` with reason `no_answer` (its `data.origin` names the page's origin).
That is also why the dev server refuses to start on another port (`strictPort`): if something else holds 5173, free
the port rather than letting Vite pick 5174.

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
npm test                        # unit tests (no network): config, errors, Support ID, token decoding, the backend,
                                # amount formatting, the cap, "Max $9" and over-cap helpers, the token list,
                                # Horizon parsing,
                                # the check that a built swap belongs to the signed-in wallets, the mainnet demo state
                                # and the plain-language mainnet refusals
npm run build                   # production build into dist/
```

`.env.local` is gitignored. It holds:

| Variable | Used by | What |
|---|---|---|
| `VITE_HANA_PUBLISHABLE_KEY` | page | Your `pk_test_…` key |
| `VITE_HANA_ENVIRONMENT` | page | `sandbox-dev` (NEAR testnet), the only environment SDK 0.2.0 ships |
| `VITE_BASE_SEPOLIA_RPC` | page | Optional: your own Base Sepolia RPC (default `https://sepolia.base.org`) |
| `VITE_BASE_RPC` | page | Optional: your own Base mainnet RPC (default `https://mainnet.base.org`) |
| `VITE_STELLAR_HORIZON` | page | Optional: your own Stellar mainnet Horizon (default `https://horizon.stellar.org`) |
| `VITE_STELLAR_SOROBAN_RPC` | page | Optional: your own Stellar mainnet Soroban RPC (default `https://rpc.ankr.com/stellar_soroban`, the one Sodax's config uses) |
| `HANA_APP_ID` | server | Your `app_…` id. It is the token's `aud`, not the publishable key |
| `HANA_IDENTITY_ISSUER` | server | `https://hana-id-api-sandbox-dev.tingtc.workers.dev/v1/identity` on sandbox-dev |
| `HANA_IDENTITY_PINS` | server | Optional, comma-separated key thumbprints |

The public mainnet endpoints are rate-limited and fine for a demo. For anything busier, use your own RPC provider: the
same three variables. The balances, Sodax's transaction building (`new Sodax({ chains: … })`) and Hana's Sodax
providers all read the same nodes.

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

These are SDK **0.2.0**, packed from Hana's `develop` branch @ `556ed46` (2026-11-06): the version number is still
0.2.0, but the tarballs include what the guide marks "SDK releases after 0.2.0", among them `hana.mainnetDemo` and the
`mainnetDemoChanged` event, and the EIP-1193 provider letting Base through when the demo allows it. After replacing
the tarballs, run `npm install` and restart `npm run dev` with `--force` (or delete `node_modules/.vite`): Vite's
pre-bundled copy of the old SDK otherwise keeps being served. TODO: upgrade to 0.3.0 when Hana releases it; it adds
`requestEmailSharing()` (the user's opt-in verified email in the identity token), which step 4 should then show.

## How the pages map to Hana's partner guide

| Page | `docs/integration.md` |
|---|---|
| Connect | 1 "Get an app", 3 "Create the client", 4 "Log in, log out" (email login, sessions), 10 "React" |
| Wallet | 3 (`hana.addresses`), 4 "Support ID", 12 "Test and live keys" |
| Sign | 8 "Signing" (EVM, Stellar), 5 (popups and clicks) |
| Identity token | 15 "Identity token (your backend)"; `server/verify.ts` is its "Verify it (Node, jose)" code |
| Balances | 3 (`hana.addresses`); balances are chain reads, not Hana calls; the trustline is 8 "Signing" (Stellar) through 11 |
| Sodax swap | 11 "Sodax adapter", 12 (why a test key stops at mainnet) |
| Every error box | 13 "Errors" and "Getting help": the error code, `data.reason`, the API request ID (`error.requestId`) and the Support ID, with a "Copy details for support" button |

Three things the guide asks of every page, which this sample follows:

- **Call `login()` and every signing method directly in the click handler**, before any `await`, so the browser lets
  Hana open its window. Anything slow (nonce and fees, a Sodax quote, the allowance check, building the swap, building
  a trustline) happens before the click.
- **Keep Hana's 320×72 px button (bottom right) uncovered**: it appears when a browser blocks the window.
- **Allow the vault in your CSP** if you set one: `frame-src https://hana-id-vault-sandbox-dev.tingtc.workers.dev`,
  plus in `connect-src` your RPCs (Base Sepolia, Base, Stellar Horizon and Soroban RPC), `https://api.sodax.com` and
  Sonic's RPC (Sodax's hub). The dev server sets no CSP.

## The mainnet demo (steps 5 and 6)

Sodax runs on **mainnet only**: its hub is Sonic mainnet and every spoke (Base, Stellar, …) is a mainnet deployment.
There is no Sodax testnet. A test app's Hana keys, on the other hand, sign for test networks only. To show a real
swap anyway, Hana runs a **sandbox-only "mainnet demo"** exception, which Hana staff turn on per app (it is on for
this sample's app on `sandbox-dev`; partner apps can't get it, and it doesn't exist in production). Under it
(`docs/integration.md` section 12):

- Hana signs on **Base (8453)** and **Stellar's public network** for that app, every request through Hana's window,
  never auto-approved;
- each transaction may move **at most $9.99, fee included**, valued by Hana with its own, deliberately high prices for
  ETH, XLM, USDC and EURC (not the page's price source);
- Hana's window shows a red banner, **"Real funds, test custody: these funds may be lost"**, the request's value and
  the wallet's balance. The pages show the same red warning.

**What the page learns.** `hana.mainnetDemo` holds the rules the vault announced (`evmChains: [8453]`, the Stellar
passphrase, `txCapUsd: '9.99'`, the price table's review and expiry dates), or `null`; `mainnetDemoChanged` fires when
Hana turns it on or off. `null` also means "not known yet", so the page waits for `hana.ready` before it says "off"
(`src/hana/mainnetDemo.ts` `watchMainnetDemo`, used through `src/hana/useMainnetDemo.ts`). Balances and Sodax swap show
it under the red warning: on, the networks and the cap; off, why every mainnet signature will be refused. The swap
page checks Hana's cap from `txCapUsd`.

**Refusals** come before any window, with nothing signed, and each has its own message
(`src/hana/mainnetDemo.ts` `refusalText`, shown by `SigningError` in `src/ui/MainnetNotices.tsx`):

| `data.reason` (code `4100` unless noted) | Meaning | What the page says / does |
|---|---|---|
| `mainnet_not_allowed` | The demo is off for the app, or the request names another mainnet | "Mainnet signing is off for this app", or which networks the demo covers |
| `mainnet_demo_over_cap` (`data.usd`, `data.capUsd`) | Hana values the request above the cap | Hana's value against the cap, and a "Use … instead" button with the amount scaled by Hana's own numbers |
| `mainnet_demo_unknown_call` | Hana can't tell how much the request could move | "Hana couldn't value this request", with the support details |
| `mainnet_demo_unpriced` | It moves an asset Hana has no price for | Hana prices ETH, XLM, USDC and EURC only |
| `mainnet_demo_prices_stale` | Hana's price table expired | Nothing is signed until Hana reviews it: tell Hana |
| `mainnet_demo_unconfirmed` (code `api_unavailable`) | The vault couldn't confirm with Hana's API that the demo is still on | Try again in a few seconds |

**Hana's prices aren't the page's.** The page pre-checks the cap and aims "Max $9" with Sodax's oracle. Hana's own
prices are higher on purpose and aren't given to the page, so a swap the page shows at about $9 can still come back
`mainnet_demo_over_cap` (ETH most of all). The refusal carries Hana's value; the page scales the amount down by it and
offers the smaller amount in one click. See `FRICTION.md`.

| | Any test key | Needs the demo on for the app |
|---|---|---|
| Balances on Base and Stellar, USD values, trustline status | yes | |
| Read-only preview of any public address pair (signed out) | yes | |
| Live Sodax quotes, "Max $9", Sodax's minimum (about $1) | yes | |
| ERC-20 allowance check, the unsigned `approve` | yes | |
| Building the swap intent (`createIntent({ raw: true })`), both directions | yes (Stellar: the account must hold the input, Sodax simulates it) | |
| Add USDC / EURC trustline (Stellar `change_trust`) | | yes |
| Approve USDC / EURC on Base | | yes |
| Sign and send the swap, either direction, then Sodax's status and the balance watch | | yes |
| Hana's Sodax provider on Base Sepolia (0 ETH self-transfer) | yes (needs Base Sepolia ETH) | |

### Demo script

1. Sign in on Connect (step 1). Open Balances (step 5): both wallets show zero, and Stellar says "Not on Stellar
   mainnet yet".
2. Fund the wallet, **less than $10 in total**:
   - about $5 of **ETH on Base** to the EVM address (copy it from the Base card), from any wallet or exchange that
     withdraws to Base;
   - about **5 XLM** to the Stellar address. 1 XLM creates the account, each trustline locks 0.5 XLM more, and the rest
     pays fees.
3. Press **Refresh**: ETH and XLM appear with their USD values. USDC on Stellar shows "No trustline": press **Add USDC
   trustline** and approve in Hana's window (a Stellar mainnet signature, under the demo).
4. Open Sodax swap (step 6). **Base → Stellar**, pay **ETH**, receive **USDC** (or XLM). Press **Max $9**, or type an
   amount; the quote updates as you type. Check "you receive about" and the USD estimate.
5. **Build swap**: the page checks what the swap needs (trustline, balance, Hana's $9.99 cap by Sodax's
   prices) and builds the intent; it shows what is sent, the minimum received and the intent hash.
6. **Swap with Hana**: Hana's window opens with its value of the swap; approve. If Hana values it over $9.99 (its
   prices are higher than Sodax's, ETH most of all), nothing opens: the page shows Hana's value and a "Use … instead"
   button; press it, build again and swap. The page links the Base transaction (Basescan), hands it to Sodax,
   and shows Sodax's status (relay, the intent on Sonic, the solver) while it polls your USDC balance on Stellar.
7. When the USDC arrives (usually a minute or two) the Stellar card highlights it with `+…`. If it takes longer, the page
   says "Still settling" and keeps checking; after 15 minutes it stops and offers "Keep watching".
8. **New swap**, switch to **Stellar → Base**, pay USDC (or XLM), receive ETH, and swap back the same way
   (stellar.expert links the Stellar transaction).

Afterwards, move what's left to a wallet you control: these keys are test custody.

### How it works

- **Quote** (`src/sodax/swap.ts` `quote`): `sodax.swaps.getQuote` for the pair and amount. Read-only, live mainnet
  prices. Below about $1 of input Sodax's solver answers `-23` "Input amount too low"; Sodax publishes no minimum, so
  the page shows a $1.05 hint and lets the quote decide.
- **The cap** (`src/swap/limits.ts`): the input and the quoted output are valued with Sodax's oracle; above Hana's cap
  (`hana.mainnetDemo.txCapUsd`, $9.99) the page won't build. Hana re-values every request with its own prices and has
  the last word (`mainnet_demo_over_cap`, then `amountUnderCap` scales the amount by Hana's value). "Max $9" is the
  least of about $9 worth and what the wallet can spend, keeping 0.00005 ETH or 0.5 XLM back for fees.
- **Approval** (`checkApproval`): USDC and EURC on Base need an ERC-20 allowance for Sodax's asset manager:
  `sodax.swaps.isAllowanceValid` and, when it's short, the unsigned `sodax.swaps.approve({ raw: true })`, sent with
  Hana's provider in its own click. ETH and Stellar inputs need none.
- **Build** (`buildSwap`): `sodax.swaps.createIntent({ raw: true })` with the user's Hana address on the source chain as
  the payer and their other Hana address as the receiver. On Base it is a call to Sodax's asset manager; on Stellar a
  simulated, assembled Soroban transaction (which needs the account to hold the input, and pins its sequence number).
- **Whose swap** (`checkBuiltFor`, `src/swap/owner.ts`): a built swap belongs to the wallets it was built for. Signing
  in or out, switching account or leaving the preview throws it away, and right before the signature the click checks
  the transaction's sender and the intent's encoded source and destination (`encodeAddress`) against the signed-in
  Hana addresses; on any mismatch it signs nothing and asks to build again.
- **Sign** (`sendSwap`): in the click, `createSodaxEvmProvider(client, { chainId: 8453 }).sendTransaction(tx)` or
  `createSodaxStellarProvider(client, { networkPassphrase: pubnet, … }).signAndSendTransaction(tx)`. The Stellar
  provider passes the pubnet passphrase on each signature, so `createHana`'s own `stellar` network stays the testnet for
  the Sign page.
- **Deliver** (`submitToSodax`, `swapStatus`): what `sodax.swaps.swap()` does after signing: `sodax.api.swaps.submitTx`
  (Sodax's backend relays and asks the solver), falling back to `relayTxAndWaitPacket` and `postExecution` from the
  page; then `sodax.swaps.getDetailedStatus` until it's solved, and `getSolvedIntentPacket` for the delivery
  transaction. `src/swap/useSwapTracker.ts` polls that and the destination balance every 6 seconds.

`sodax.swaps.swap({ raw: false, walletProvider })` does build, sign and deliver in one call, but it awaits the allowance
check and simulation before it signs, so Hana's window would open outside the click (unless you call
`hana.prepareApproval()` first). Building first keeps the click instant and lets the page show the transaction.

### On mainnet, after Hana's launch

A real partner does the same thing with a **live key** and none of the demo's limits:

1. Hana registers a live app for you (`pk_live_…`): live keys come from the mainnet MPC, after Hana's address freeze,
   so addresses are permanent. Use `environment` for Hana's production deployment and your production origin.
2. Configure the chains you use in `createHana({ evm: { chains: [{ id: 8453, rpcUrl }] }, stellar: { networkPassphrase:
   'Public Global Stellar Network ; September 2015' } })`, with your own RPC providers (not the public endpoints).
3. Keep this page's flow: quote, allowance, `createIntent({ raw: true })` before the click, Hana's provider in the click,
   `submitTx` and status after. There is no $10 cap and no red warning; instead show Hana's normal approval window and
   your own limits, fees (Sodax partner fees) and slippage.
4. Handle Stellar's onboarding: account activation (Sodax offers sponsored activation, `sodax.sponsoring`) and
   trustlines before the first non-XLM delivery.
5. Show the Support ID and the error details as this sample does; Sodax's intent hash and transaction links help both
   support teams.

## Tokens

Each chain's gas token plus Circle's USDC and EURC: Sodax lists all six as swap tokens on Base and Stellar
(`sodax.config.getSupportedSwapTokensByChainId`), and quotes route for every pair under $10. Sodax lists more (weETH,
cbBTC, SODA, bnUSD, …); this sample keeps to the most familiar ones. `src/tokens.ts` holds them, and the swap page
compares them with Sodax's live config (`checkAgainstSodax`) and disables any token that disagrees.

| Token | Chain | Address / issuer | Verified against |
|---|---|---|---|
| ETH | Base | native | Base's gas token; Sodax uses `0x000…000` |
| USDC | Base | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` (6 decimals) | [Circle: USDC contract addresses](https://developers.circle.com/stablecoins/usdc-contract-addresses), on-chain `symbol()`/`decimals()`, Sodax config |
| EURC | Base | `0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42` (6 decimals) | [Circle: EURC contract addresses](https://developers.circle.com/stablecoins/eurc-contract-addresses), on-chain, Sodax config |
| XLM | Stellar | native; Sodax uses its asset contract `CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA` | Stellar's gas token; contract id computed from the native asset on pubnet |
| USDC | Stellar | issuer `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`; asset contract `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75` | Circle's USDC list, the issuer's [stellar.toml](https://www.centre.io/.well-known/stellar.toml), contract id computed from `USDC:GA5Z…` on pubnet, Sodax config |
| EURC | Stellar | issuer `GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2`; asset contract `CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV` | Circle's EURC list, [circle.com stellar.toml](https://www.circle.com/.well-known/stellar.toml), contract id computed, Sodax config |

All Stellar amounts are 7 decimals. Only the right issuer counts: anyone can issue a Stellar asset called "USDC", and
the balance reader matches the issuer exactly.

## Prices

USD values come from **Sodax's own price oracle** (`sodax.backendApi.getOracleCandles`, the latest one-minute close,
cached by Sodax for about 10 seconds and by the page for 30). They are labelled approximate everywhere: they drive the
display, the page's cap check and "Max $9" (Hana values each request with its own prices); what a swap returns is the solver's quote.

## Read-only preview

Signed out, the Balances and Sodax swap pages accept any public Base address and Stellar account ("Preview these
addresses"): balances, quotes and the built intent work for them, and nothing can be signed. Handy to try the page
before funding a wallet. The pair lives in this tab's `sessionStorage` only.

## Design

The colours are derived from Sodax's public palette: the CSS custom properties served by
<https://sodax.com> (cherry-soda `#a55c55`, cherry-dark `#964d48`, cherry-brighter `#e3bebb`, yellow-soda `#ffd92f`,
espresso `#483434`, charcoal `#1d1414`, almost-white `#f8f3f3`, clay `#6b5c5b`), adjusted where needed for WCAG AA
contrast, with light and dark themes following the system setting (the header's switch overrides it). This is a Hana
ID sample, not a Sodax product: it uses no Sodax logo or wordmark (TODO for the Sodax team: supply logo assets and usage
terms if you want them shown). Type is Schibsted Grotesk and JetBrains Mono, icons are Phosphor, all installed from npm
(no CDN).

## Layout

```
src/
  main.tsx              HanaProvider at the root
  tokens.ts             the demo tokens (addresses, issuers, sources) and the check against Sodax's config
  hana/                 config (key, environment, chains, mainnet endpoints), errors, the mainnet demo
                        state, EVM and Stellar helpers
  identity/             token decoding for display, the Support ID from `sub`, the call to the backend
  balances/             Base (viem) and Stellar (Horizon) balance readers, formatting, the balances hook and panel,
                        the read-only preview addresses, explorer links
  sodax/                the Sodax instance, quote / approval / intent / send / status, trustlines, oracle prices,
                        Hana's Sodax providers, the Buffer polyfill
  swap/                 the cap, "Max $9" and minimum helpers, the post-send tracker
  pages/                one file per step
  ui/                   presentational pieces (panels, code blocks, notices, copy buttons, theme switch)
server/                 the identity token backend (Node, jose): verify.ts, app.ts, index.ts
test/                   unit tests (vitest)
vendor/                 the Hana SDK tarballs
```
