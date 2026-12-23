# The pages, step by step

What each page shows, how it maps to Journear's partner guide, and how it handles errors. Balances and the Sodax swap have
their own page: [swaps.md](swaps.md).

| Step | Page | What it shows |
|---|---|---|
| 1 | Connect | `HanaProvider`, one **Sign in** button (`login()`; the app's settings at Journear decide what the window asks), sign-in progress and cancel, "You’re signed in" as soon as Journear's window closes (`walletLoading`), a returning user's wallet and balances shown at once (`unconfirmedAddresses`, once Journear switches it on for the app), session restore on reload, log out |
| 2 | Wallet | The user's EVM and Stellar addresses, testnet balances, the same wallets' mainnet balances, the Support ID |
| 3 | Sign | `personal_sign`, a Base Sepolia transaction (`eth_signTransaction`, optional broadcast), a Stellar message, each through Journear's approval window; "Check in with no network fee" (`hana.evm`, SDK 0.5.0) only when Journear offers it ([below](#check-in-with-no-network-fee)) |
| 4 | Identity token | `useIdentityToken()`, its claims (decoded for display), "Share my email" (`useEmailSharing()`, the `email` claim), and a backend (`server/`) that verifies it (a build with no backend shows a note instead) |
| 5 | NEAR | The user's NEAR testnet account (`hana.near`, SDK 0.4.0); "Write with no NEAR" to a guestbook (`hana.near.activate`, a NEP-366 delegate action, `signDelegateAction`, `relay`) and its latest messages; a NEP-413 message (`signMessage`), checked locally. Testnet only ([below](#near-step-5)) |
| 6 | Balances | ETH, USDC, EURC, USDT on Base, ETH, USDC, USDT on Arbitrum, S, wS, USDC, USDT, WETH on Sonic and XLM, USDC, EURC on Stellar (mainnet), USD values, Stellar trustlines and "Add USDC trustline". The code is under "For developers", closed |
| 7 | Sodax swap | Between Base, Arbitrum, Stellar and Sonic, any way round (a network Journear doesn't sign on for your app yet is shown, but can't be picked): the networks and tokens, the amount with "Max", what you receive, Approve when an ERC-20 needs it, Swap, then the progress and the transaction links. USDC ⇄ USDC also has a Bridge/Swap switch (Bridge by default); USDT ⇄ USDT is a bridge only, shown once Journear lists USDT. The code, the built transaction and a test on Base Sepolia are under "For developers", closed |

## How the pages map to Journear's partner guide

| Page | `docs/integration.md` |
|---|---|
| Connect | 1 "Your app and the partner portal", 3 "Create the client", 4 "Log in, log out" (email login, sessions), 10 "React" |
| Wallet | 3 (`hana.addresses`), 4 "Support ID" and `exportKey`, 12 "Test and live keys" |
| Sign | 8 "Signing" (EVM, Stellar, "Gas-free actions"), 5 (popups and clicks), 13 "What to show your user" |
| Identity token | 15 "Identity token (your backend)", "Email sharing" and "Support ID from the `sub`"; `server/verify.ts` is its "Verify it (Node, jose)" code |
| NEAR | 8 "Signing", "NEAR" (the account, gasless with `relay` and `activate`, NEP-413), 5 (popups and clicks), 12 (a test app signs NEAR testnet only) |
| Balances | 3 (`hana.addresses`); balances are chain reads, not Journear calls; the trustline is 8 "Signing" (Stellar) through 11 |
| Sodax swap | 11 "Sodax adapter", 12 (why a test key stops at mainnet) |
| Every error box | 13 "Errors" and "Getting help": the error code, `data.reason`, the API request ID (`error.requestId`) and the Support ID, with a "Copy details for support" button, folded under **Details** |

Three things the guide asks of every page, which this sample follows:

- **Call `login()` and every signing method directly in the click handler**, before any `await`, so the browser lets
  Journear open its window. Anything slow (nonce and fees, a Sodax quote, the allowance check, building the swap, building
  a trustline, NEAR's key nonce and block height, activating a new NEAR account) happens before the click.
- **Keep Journear's 320×72 px button (bottom right) uncovered**: it appears when a browser blocks the window.
- **Allow the vault in your CSP** if you set one: `frame-src https://hana-id-vault-sandbox-dev.tingtc.workers.dev`,
  plus in `connect-src` your RPCs (Base Sepolia, Base, Stellar Horizon and Soroban RPC), `https://api.sodax.com`,
  Sonic's RPC (Sodax's hub), and for NEAR your NEAR testnet RPCs (`https://test.rpc.fastnear.com`,
  `https://rpc.testnet.near.org`) and Journear's API, `https://hana-id-api-sandbox-dev.tingtc.workers.dev`
  (`hana.near.relay` and `activate` call it from your page). The dev server and this sample's `public/_headers` set no
  CSP, so nothing here blocks them.

## When a service is busy

The demo runs on free tiers and public endpoints, so now and then Journear's API, Sodax or a public RPC limits it. Such
a failure shows the same notice, "**The demo is busy right now.** Please try again in a few minutes.", with the
code, reason and request ID (or the service's own message) folded under **Details**, with "Copy details for support"
for Journear's errors. The page doesn't retry these by itself: trying again is the user's click. What counts
(`src/hana/errors.ts` `isBusy`, shown by `BusyNotice` in `src/ui/Notice.tsx`):

| Source | Counts as busy |
|---|---|
| Journear | `rate_limited` (apart from the longer limits below); `api_unavailable` with no `data.reason`, or `email_match_unavailable` / `path_unconfirmed`, or (NEAR's relayer) `relayer_busy` / `relayer_unavailable` / `near_unavailable` / `near_rpc_unavailable` / `rate_limiter_unavailable` / `directory_unavailable`; `identity_unavailable` with no reason |
| Any HTTP answer | 429 and 503: a `status` on the error, its `data`, its `response` or a `cause`, or in the message ("Horizon answered 429", viem's "Status: 503") |
| Sodax | While preparing or approving: a failure with code `429` or `503`, "too many requests" |
| Any message | "rate limit", "quota", "service unavailable", "temporarily blocked" |

**When Sodax doesn't answer** (`src/sodax/cooldown.ts`), the swap page says so itself. A failed price or bridge limit is
asked for once more after 2 seconds, and nothing shows unless that fails too. Then, for a price, the page stops asking
Sodax for 30 seconds (longer each time it fails again, up to 5 minutes), shows "Sodax isn't answering right now. Trying
again soon.", and asks once when the pause ends, so the notice goes away by itself; "Try again" stays. The bridge limit
comes from Sonic's RPC, so it starts no pause: the notice is "Sodax couldn't answer." with "Try again". Building,
approving and sending are never repeated by the page.

Everything else keeps its own message: `api_unavailable` with `mainnet_demo_unconfirmed` ("try again in a few
seconds"), `path_disputed` or `consent_not_recorded`, `identity_unavailable` with `no_share`, Journear's own `busy`
(another sign-in, export or action for this wallet is in progress), the mainnet refusals, and Sodax's solver refusals.

**Which sentence a Journear error shows** (SDK 0.5.0, the guide's section 13 "What to show your user";
`src/hana/errors.ts` `describeError`). Journear's errors carry `error.userMessage`, a plain sentence the SDK works out
from the code and `data.reason` alone, and `userMessageFor(code, data)` gives the same for an error a library rebuilt
(the Journear code in `data.code`). The notices show it, except where the sample knows more: the long limits below
(with the wait), a mainnet demo refusal (which the SDK has no sentence for), and a reason the
SDK words only by its code while the sample has a closer line (some NEAR relayer reasons, email sharing being off for
the app, the vault's load reasons). An error that isn't Journear's (Sodax, an RPC) keeps the sample's own text. The
sample matches only codes and reasons, never either text: both may be reworded.

**A sign-in the user stopped** isn't shown as an error (`src/hana/login.ts` `loginOutcome`): `login_cancelled` (the
window closed, Cancel sign-in, `link_remove` when the user chose to remove this sign-in from the wallet it was linked
to, or any other reason) gets a calm note. `link_pending` keeps the error notice and says from when the sign-in can open the wallet.

**Limits with a longer wait** get their own message instead, since "a few minutes" would understate them
(`src/hana/errors.ts` `limitText`, for the call the page names):

| Call | Limit (guide) | What the page says |
|---|---|---|
| `exportKey()` (Wallet) | 3 exports an hour for each wallet (section 4) | "Key exports are limited to 3 an hour for each wallet. Please try again later: it can take up to an hour." |
| The identity token (Identity token) | a few a minute per session and user, and the app's quota per minute and per hour (section 15) | "Identity tokens are limited each minute for every session, and each hour for the whole app. Please try again in a minute. If this keeps showing, the hourly limit is used up: it can take up to an hour." |
| A gasless NEAR write (NEAR) | Journear's relayer: per minute and per day, per account and per app | "Free NEAR writes are limited each minute and each day, for every account and for the whole app. Please try again in a minute. If this keeps showing, today's limit is used up." |
| The same, `data.reason: 'app_budget_exhausted'` | the app's daily NEAR budget at the relayer | "This app has used up today's free NEAR writes. Please try again tomorrow (UTC)." |

If the error carries a retry time (`retryAfterMs`, `retryAfterS` or `retryAtMs` in `data`), the message says "Please
try again in about N minutes" instead. Since SDK 0.4.1 the NEAR relay refusals carry `retryAfterS` (and from 0.5.0 a gas-free action's refusals can too); other `rate_limited` errors carry none. A key export's limit is normally
shown in Journear's export window, not returned to the page (`exportKey()` has already resolved by then).

## Signed out by Journear

A user can sign this device out of the app from Journear's own page (Passport Home), from another device ("log out other
devices"), or by signing in to the app again in another tab. An open tab then ends its session within about a minute,
and Journear tells the page why: the `disconnect` event has `reason: 'signed_out'` (SDK 0.3.1), and a request refused for
it rejects with 4900 and `data.reason: 'signed_out'` (the guide's sections 3 and 4). The vault is fine, so the sample
asks for a new sign-in, not a reload: "**Signed out.** You were signed out on this device (from Passport Home, another tab
or another device). Sign in again." with a link to Connect, on every page, until the user signs in again
(`src/ui/SignedOutNotice.tsx`, listening with `useHanaEvent('disconnect', …)`). A refused request's error box says the
same (`src/hana/errors.ts`, `4900:signed_out`). A `disconnect` without a reason shows no notice, and a plain 4900 keeps
"The connection to Journear was lost. Reload the page and sign in again."

## NEAR (step 5)

Since SDK 0.4.0 each user also has a **NEAR account**: an implicit account (64 hex characters, its Ed25519 key) in your
app's scope, on **NEAR testnet**. It exists on chain only once something is sent to it. The step lives in
`src/pages/NearPage.tsx`, its logic (no React) in `src/hana/near.ts`, its config in `src/hana/config.ts`
(`NEAR_TESTNET`).

- **Your NEAR account**: `addresses.near` (also on the Wallet page), with a NearBlocks testnet link and whether it is on
  testnet yet (`view_access_key` on the NEAR RPC).
- **Write with no NEAR**: a message to the guestbook (`hana-id-guestbook-dev1.testnet` on sandbox-dev), which the user
  pays nothing for:
  1. *Before the click.* The page reads the user's key (its nonce and the final block height) when the step opens, and
     again when the user focuses or types in the message box. A brand-new account isn't on testnet, and Journear won't sign
     a test app's delegate action for it (`near_key_unknown`), so on that first sign of interest the page calls
     `hana.near.activate()`: Journear's relayer creates the account (a zero-value transfer, no window).
  2. *In the click.* With a read under a minute old, the click builds the borsh NEP-366 `DelegateAction`
     (`add_message({ text })`, 10 Tgas, no deposit, `nearDelegateNonce` from `@hana-id/core/near`, expiring 600 blocks
     after the read) and calls `hana.near.signDelegateAction` before any `await`, so Journear's window opens. Without a
     fresh read, the click calls `client.prepareApproval()` first (the window opens now), reads and activates, then
     signs into that window.
  3. `hana.near.relay({ network: 'testnet', signedDelegateAction })`: Journear's relayer wraps it in its own transaction and
     pays the gas. The page shows the transaction on NearBlocks and reads the guestbook until the message shows.

  Right after a sign-in, Journear's API answers `activate` and `relay` with **409 `near_account_unrecorded`** for a few
  seconds (Journear records the user's NEAR account for your app in the background just after login). The page retries
  for about 20 s with a growing pause (`retryWhileUnrecorded`), and twice on `relayer_busy`; a refused call sent
  nothing. After a nonce or expiry refusal it reads the key again, so the next click doesn't reuse a stale read.
  Every other refusal reads in plain words (`src/hana/errors.ts`, the NEAR rows), with the code, reason and request ID
  under it.
- **Latest messages**: the guestbook's `get_messages`. Anyone can write anything there, so the list is **untrusted**:
  `parseMessages` keeps only well-formed entries (a valid account id, bounded text and numbers), `displayText` turns
  control, bidi and zero-width characters into U+FFFD (an emoji sequence keeps its joiner) and cuts at 200 characters,
  and React renders the text as text (no HTML, no links).
- **Sign a message (NEP-413)**: `hana.near.signMessage({ message, recipient: location.host, nonce })` with 32 random
  bytes. The page checks the signature the way a backend would (`checkNep413`: Ed25519 over sha256 of the NEP-413
  payload, with the key the implicit account id is, through WebCrypto; a browser without Ed25519 says it can't
  check). A real backend issues the nonce and accepts it once.

**Testnet only, and gated.** Every NEAR call names `network: 'testnet'`, the guestbook must be a `.testnet` account
(`nearTestnetConfig`), and the step shows nothing to sign unless the client's key is a test key (`client.testApp`).
A test app's Journear refuses NEAR mainnet (4100 `mainnet_not_allowed`): Journear's mainnet demo covers Base, Arbitrum and Stellar only,
never NEAR. The Sodax and Balances pages are untouched. There is no separate mainnet build of this sample: the hosted
demo is the same build with the same test key, so the NEAR step there is on NEAR testnet like everywhere else. Never
fund a test app's NEAR account on mainnet.

**What your app needs for the relayer** (Journear's API, `POST /v1/near/relay` and `/v1/near/activate`): your publishable
key and a page origin in force for the app (the same origins the vault needs: if Journear loads on the page, these pass);
an app that isn't suspended; the user signed in through SDK 0.4.0, so Journear's vault records their NEAR account for your
app's scope (that is what `near_account_unrecorded` waits for); and, on sandbox-dev, a call Journear's relayer pays for:
zero-deposit function calls of at most 10 Tgas to the contracts Journear allows (today, the guestbook above;
`receiver_not_allowed` otherwise). Limits: per account and per app each day, and a small daily NEAR budget per app
(`app_budget_exhausted`, "try again tomorrow (UTC)").

**Not shown here:** `hana.near.signTransaction` (an ordinary NEAR transaction your own NEAR pays for; the guide's
section 8 has it with `@near-js/transactions`) and `client.exportKey('near')`.

## Email sharing (step 4)

Your backend sees a user's email only if they share it with your app, on Journear's own sheet (your app's name and the
exact address). Journear turns **email sharing** on for your app; until then the page shows
`email_sharing_unavailable` (`data.reason: 'off'`).

On the Identity token page, **Share my email** calls `useEmailSharing().request` directly in the click, like `login()`,
so Journear's window opens at once, and the page shows the answer: granted, declined, or dismissed (the window was closed).
On granted or declined it fetches a new token, and the claims table shows `email` and `email_verified` once shared; the
backend's "Verified" panel shows the address as well. Key users on `sub`, never on the address.

**Stopping.** The same button, labelled **Manage email sharing** once shared, opens Journear's sheet with **Stop sharing**.
It stays visible while signed in: the guide requires this of any app with an auto-approve policy, whose users may never
see Journear's approval window. After a stop, new tokens lose `email` at once; tokens already issued keep it until they
expire (at most 1 hour), and whatever your backend stored is yours to delete.

## Check in with no network fee

SDK 0.5.0 adds **gas-free actions**: Journear's relayer sends contract calls for the user and Journear pays the network
fee, after the user approves them in Journear's window (never automatically). The Sign page has a small example,
"Check in with no network fee" (`src/pages/CheckInPanel.tsx`, its logic in `src/hana/sponsor.ts`): one button that
calls `checkIn()` on Journear's demo CheckIn contract with `hana.evm.sendSponsored`, in the click, and links the
transaction once it ran.

**It appears only when Journear offers it**, and renders nothing otherwise: the user is signed in, `hana.ready` has
resolved (the chains Journear pays on arrive with it), `hana.evm.sponsoredChains` includes Base Sepolia, a check-in
contract is pinned for Base Sepolia in `@hana-id/core` (`DEMO_CHECK_IN`), and `hana.evm.sponsorship(84532)` answers
`available: true` for this app now. Any failed check hides it. Today none of that holds on sandbox-dev (no Journear
environment pays network fees yet, and the check-in contract is pinned only for the local test chain), so the Sign page
looks and works exactly as before. Free network fees are off by default and only for the contracts and functions
Journear allows for your app: ask Journear to add yours, and put it in `checkInTarget`. A refusal shows the SDK's
sentence (`userMessage`), for example "Journear’s free network fees for this app are used up for today. Try again
tomorrow."

### Running against hana-id's local stack

Not with the packed SDK. Its `@hana-id/web` knows one environment, `sandbox-dev` (`HANA_ENVIRONMENTS`), and
`createHana` throws for any other name. hana-id's local stack (`apps/e2e`, env `local-e2e`, the only place gas-free
actions run today, on a mocked chain 31337) deliberately keeps its env out of the packed SDK and builds its own pages for
its Playwright suite. Running this sample against it would need a `@hana-id/web` built with that env, the stack
up, `http://localhost:5173` allowed for a local app, and chain 31337 in this sample's `evm.chains`; hana-id's own
end-to-end tests (`apps/e2e/tests/evm-sponsor.spec.ts`) cover that path instead.

## Read-only preview

Signed out, the Balances and Sodax swap pages accept any public Base address and Stellar account (open "Look at any
public address"): balances, quotes and the built intent work for them, and nothing can be signed. Handy to try the page
before funding a wallet. The pair lives in this tab's `sessionStorage` only.

## Design

The colours are derived from Sodax's public palette: the CSS custom properties served by
<https://sodax.com> (cherry-soda `#a55c55`, cherry-dark `#964d48`, cherry-brighter `#e3bebb`, yellow-soda `#ffd92f`,
espresso `#483434`, charcoal `#1d1414`, almost-white `#f8f3f3`, clay `#6b5c5b`), adjusted where needed for WCAG AA
contrast, with light and dark themes following the system setting (the header's switch overrides it). This is a
Journear Passport sample, not a Sodax product: it uses no Sodax logo or wordmark. If you want Sodax's logo shown, send us the
assets and usage terms. Type is Schibsted Grotesk and JetBrains Mono, icons are Phosphor, all
installed from npm (no CDN).

### Journear Passport's own elements

The page is the partner's, so it keeps the Sodax style above. Only the parts that are Journear Passport itself are drawn
in the Journear Passport design system (v0.5), the way Journear's own pages are:

- Journear's notices: the "Signed out" alert on every page (`src/ui/SignedOutNotice.tsx`, and `Notice`/`ErrorNotice`
  with `look="journear"`; every other box keeps the page's style);
- the session chip in the top bar (`src/journear/StatusChip.tsx`: Starting Journear, Signed out, Signing in, Signed in,
  Journear unavailable; with SDK 0.7.0 it says Signed in, still busy, while the wallet loads).

The sign-in entry on Connect (**Sign in**, the optional email address, the sign-in
progress) is the partner's own UI, so it keeps the Sodax style like the rest of the page.

Their styles are in `src/journear/journear.css`, scoped so nothing leaks into the page: the `--jp-*` tokens are declared
on a `.jp-scope` wrapper (not on `:root`), every rule starts with `.jp-scope`, and they read only `--jp-*` variables
(`test/journear.test.ts` checks this, and WCAG AA for each text colour in both schemes). The tokens and rules are a
subset of Journear's `tokens.css` and `components.css`, copied in because a partner installs only the SDK; they follow
the page's light or dark theme. Their font is IBM Plex Sans 400 and 600, self-hosted from `@fontsource/ibm-plex-sans`
(latin); Archivo isn't needed, since no element here shows the wordmark. Journear's own windows (sign-in, approvals, key
export) and the 320×72 px pop-up button come from Journear's vault, not from this page.

## Layout

```
src/
  main.tsx              HanaProvider at the root
  hana/                 config (key, environment, chains, mainnet endpoints, NEAR testnet), errors,
                        EVM, Stellar and NEAR helpers (near.ts: reads, the guestbook, the delegate
                        action, the relayer retry, NEP-413 checking), login.ts (a stopped sign-in), sponsor.ts (the
                        gas-free check-in and its gate)
  identity/             token decoding for display, the call to the backend
  balances/             Base (viem) and Stellar (Horizon) balance readers, the balances hook and panel,
                        the read-only preview addresses, explorer links; Solana (solana.ts, PublicNode) and Sui
                        (sui.ts, Mysten's GraphQL) readers with post.ts, not wired to the page yet
  sodax/                the Sodax instance, quote / approval / intent / send / status, the bridge, trustlines,
                        oracle prices, Journear's Sodax providers, the Buffer polyfill (load it before @sodax/sdk);
                        tokens.ts: the demo tokens (addresses, issuers, sources) and the check against Sodax's config;
                        limits.ts: "Max" (Journear's prices), the minimum and bridge-limit helpers; routes.ts: which
                        routes Journear signs, and which the page offers; owner.ts: the owner check; mainnetDemo.ts:
                        the mainnet demo state; format.ts: amounts. It needs only itself and hana/
  swap/                 swap-or-bridge and the network pickers, the post-send tracker
  pages/                one file per step
  journear/             Journear Passport's own elements (session chip, alerts, icons) and their scoped styles, journear.css
  ui/                   presentational pieces (panels, code blocks, folds, notices, copy buttons, theme switch)
server/                 the identity token backend (Node, jose): verify.ts, app.ts, index.ts
test/                   unit tests (vitest); fixtures/: recorded Solana and Sui mainnet answers for the readers
scripts/                npm run setup, npm start and its port check
```
