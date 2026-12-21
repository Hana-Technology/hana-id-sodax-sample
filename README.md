# Journear Passport × Sodax integration sample

## Quick start (5 minutes)

You need Node 22.12+ (`nvm use`) and the key and app ID Journear sent you.

```sh
npm run setup -- --key pk_test_… --app app_…   # writes .env.local, installs
npm start                                       # page and backend; Ctrl-C stops both
```

Open http://localhost:5173. The wallet-kit example: the same `npm run setup -- --key pk_test_…` in
[`examples/sodax-wallet-kit/`](examples/sodax-wallet-kit/), then `npm run dev`.

A small web app that shows, step by step, how a partner adds **Journear Passport** (embedded wallets from a Google or email
sign-in) to their own app and uses those wallets with the **Sodax SDK**: a cross-chain swap between Base, Arbitrum, Stellar
and Sonic, any way round, from one of the user's Journear wallets to another, and, for USDC, Sodax's 1:1 stablecoin bridge
(and for USDT between Base, Arbitrum and Sonic, once Journear lists it: [below](#the-usdt-bridge)). Since SDK
0.4.0 it also shows the user's **NEAR** account on testnet: a guestbook write that needs no NEAR (Journear's relayer
pays the fee) and a NEP-413 signature.

It is written the way a partner would write it: Vite, React 19 and TypeScript, plain npm, the Journear SDK installed from
the tarballs Journear hands over, and only what Journear's partner documentation describes.

| Step | Page | What it shows |
|---|---|---|
| 1 | Connect | `HanaProvider`, sign in with Google or email, sign-in progress and cancel, session restore on reload, log out |
| 2 | Wallet | The user's EVM and Stellar addresses, testnet balances, the same wallets' mainnet balances, the Support ID |
| 3 | Sign | `personal_sign`, a Base Sepolia transaction (`eth_signTransaction`, optional broadcast), a Stellar message, each through Journear's approval window; "Check in with no network fee" (`hana.evm`, SDK 0.5.0) only when Journear offers it ([below](#check-in-with-no-network-fee)) |
| 4 | Identity token | `useIdentityToken()`, its claims (decoded for display), "Share my email" (`useEmailSharing()`, the `email` claim), and a backend (`server/`) that verifies it (a build with no backend shows a note instead) |
| 5 | NEAR | The user's NEAR testnet account (`hana.near`, SDK 0.4.0); "Write with no NEAR" to a guestbook (`hana.near.activate`, a NEP-366 delegate action, `signDelegateAction`, `relay`) and its latest messages; a NEP-413 message (`signMessage`), checked locally. Testnet only ([below](#near-step-5)) |
| 6 | Balances | ETH, USDC, EURC, USDT on Base, ETH, USDC, USDT on Arbitrum, S, wS, USDC, USDT, WETH on Sonic and XLM, USDC, EURC on Stellar (mainnet), USD values, Stellar trustlines and "Add USDC trustline" |
| 7 | Sodax swap | Between Base, Arbitrum, Stellar and Sonic, any way round (pick the source and the destination): live quote, "Max" from Journear's own prices, ERC-20 approval, the built intent, Journear's signature, Sodax's status, and the balances updating when the output lands. For USDC ⇄ USDC, a Bridge/Swap switch (Bridge by default): "you receive exactly X (1:1)" and Sodax's available limit; USDT ⇄ USDT is a bridge only, shown once Journear lists USDT |

Every action sits next to the code that runs it, and the SDK calls live in small modules you can lift into your own
app: `src/hana/` (Journear, NEAR in `src/hana/near.ts`), `src/identity/` and `server/` (identity token),
`src/sodax/` (Sodax), `src/balances/` (balances and prices).

A separate example, for Sodax's own developers, lives in [`examples/sodax-wallet-kit/`](examples/sodax-wallet-kit/):
Journear Passport offered as one more wallet inside Sodax's wallet kit (`@sodax/wallet-sdk-react`), switched on per
partner, with its own `package.json` (the kit needs React 19) and the same tarballs from `vendor/`. Its dev server also
uses `http://localhost:5173` (the address the test app allows), so run one of the two at a time.

> **Journear Passport was called Hana ID.** The page, this README and the error texts use the new names ("Journear
> Passport", "Journear" for the company, "Passport Home"). The SDK packages and their symbols keep their old names:
> `@hana-id/*`, `createHana`, `HanaProvider`, `useHana`, `HanaError`, the `VITE_HANA_*` and `HANA_*` variables, and the
> `hana-id-*` hosts.

> **Test networks, plus one capped mainnet demo.** Journear's test keys (`pk_test_…`) come from the NEAR testnet MPC and
> are disposable until Journear's address freeze. Sodax has no testnet, so steps 6 and 7 use **Base, Arbitrum and Stellar mainnet**
> under Journear's sandbox "mainnet demo" exception (below). It is off by default; Journear switches it on for your test
> app during the pilot: real funds on test custody.
> Keep less than $10 in the wallet.

## Prerequisites

- Node 22.12 or later and npm.
- Chrome, Edge, Firefox or Safari (recent versions), with pop-ups allowed for `http://localhost:5173`.
- A Journear test app on `sandbox-dev` (Journear creates it for you, below) whose allowed origins include
  `http://localhost:5173`.
- A Google account Journear has added as a test user of its shared Google login (below), or email login turned on for the
  app.

## Get a publishable key

Journear's partner guide is `docs/integration.md` (Journear sends it with the SDK): section 1 covers this, section 5 the
origins and section 6 the Google client. During the pilot **Journear creates your organisation, registers your scope on
chain, creates your test app and does the console setup**, then sends you a filled-in `.env.local`; you don't do these in
the portal yourself.

> **Google sign-in on sandbox-dev works only for Journear's test users.** Journear's shared Google login runs on a Google
> consent screen in testing mode, so Google lets through only the Google accounts Journear has added as test users.
> Anyone else gets Google's "Access blocked: … has not completed the Google verification process" and never reaches
> Journear. Send Journear the Google address of everyone who will sign in: your developers and testers (and the people who
> will use the partner portal). This applies to the hosted demo too. Email login isn't affected.

1. **Send Journear:**
   - the Google address of each person who will manage the app as an **owner** (up to 5). Each becomes an on-chain
     owner of your scope and stays one, even after leaving your organisation, until another on-chain owner removes them
     (a proposal and the contract's timelock), so name only people who should hold that;
   - at least one **security contact**: an address that gets the announcement of every change to your apps' origins
     and signing settings;
   - the **app name** your users will see ("Signing in to {name} at {origin}") and the origins to start with:
     `http://localhost:5173` for this sample;
   - the Google addresses to add as **test users** (above).

   Nothing about Google clients: your scope starts on Journear's shared Google client (step 5).
2. **Accept the invite first.** Journear invites your first owner by email ("You're invited to {org} on Journear Passport"). Open it
   and click **Sign in with Google to accept**, with the Google account it was sent to (the link works once, for that
   address only, and expires after 7 days). This comes first: Journear can register your scope only once your owners have
   accepted, because their Google accounts become its **on-chain owners**. Later, sign in at the portal for sandbox-dev,
   <https://hana-id-console-sandbox-dev.tingtc.workers.dev>, with **Sign in with Google**.
3. **Journear registers your scope, creates the test app and does its console setup**, then sends you:
   - a filled-in **`.env.local`** with the next two values;
   - its **publishable key**, `pk_test_…`: public by design, it ships in your page;
   - its **app id**, `app_…`: your backend checks identity tokens against it;
   - the SDK tarballs with their checksums ([below](#the-journear-sdk-in-vendor)) and the partner guide.

   Both values are also in the header of the app's page in the portal, each with a Copy button. The identity token
   issuer and its key thumbprints, if you pin them (recommended for anything of value), are in the guide's section 15.
4. **Allowed origins.** If `http://localhost:5173` wasn't in your first list, add it on the app's **Origins** tab,
   exactly (scheme, host and port, no path). Adding an origin needs the signed-in person to be an **on-chain owner** of
   the app's scope. Your first owner is one once Journear registers the scope. An owner invited after that isn't, and sees
   one line naming the on-chain owners instead of the form, until an on-chain owner adds them: the scope's page ("Google
   clients and on-chain owners"), **Propose: set the on-chain owners to your organisation's owners**, then, after the
   contract's timelock, **Execute** (any owner). An addition is confirmed with Google, then announced by email to your
   security contacts and to Journear (within about 5 minutes). A loopback origin (`http://localhost:<port>`) on a test app
   in the sandbox takes effect as soon as it is announced; any other origin 60 seconds after the announcement on
   sandbox-dev, 24 hours in production. (While nobody has signed in to your scope yet, any origin takes effect when
   announced.) Removing an origin takes effect at once and signs out the users who signed in there.
5. **Google sign-in** uses Journear's shared Google client: nothing to set up in Google Cloud, only the test users above.
   To use your own client instead, an on-chain owner adds it in the portal from the scope's page (**Add your own Google
   client**), with a sign-in on that client that proves it is yours; the addition waits the contract's timelock. Journear
   doesn't register a client ID you send. Your users' addresses are the same either way (guide section 6).
6. **Email sign-in** is off until an owner turns it on from the app's **Email login** page, in two steps, each
   confirmed with Google: first for the app, then an on-chain owner adds the scope's email client, which waits the
   scope's timelock and is then applied (any owner, from the same page). Until then, "Continue with email" answers
   `login_method_unavailable`.
7. For "Share my email" on the Identity token page (the sample's step 4), an owner turns on the app's **email
   sharing** setting: partner portal, the app's **Login & sessions** page, "When the app asks" (`on_request`). Until it
   is on, the button answers `email_sharing_unavailable` (`off`).

The page only works on an allowed origin. On any other origin Journear's vault stays silent, and after about 3 seconds
the Connect page shows `vault_unavailable` with reason `no_answer` (its `data.origin` names the page's origin).
That is also why the dev server refuses to start on another port (`strictPort`): if something else holds 5173, free
the port rather than letting Vite pick 5174.

## Install and run

```sh
cp .env.example .env.local      # then put your pk_test_ key (and app id) in it, or use the .env.local Journear sent
npm install                     # installs the Journear SDK from vendor/*.tgz
npm run dev                     # http://localhost:5173
npm run server                  # second terminal: the identity token backend on 127.0.0.1:8787
```

Other commands:

```sh
npm run typecheck               # page, server and tests
npm test                        # unit tests (no network): config, errors, which failures read as "busy" and
                                # which limits have their own message, Support ID,
                                # token decoding, the backend, the page with and without a backend (VITE_HAS_BACKEND),
                                # amount formatting, the cap, "Max" (Journear's prices) and over-cap helpers, the token list,
                                # Horizon parsing, the route table and the network pickers, Arbitrum (balances,
                                # swaps from it, the USDC bridge to and from Sonic with the router-wallet approval),
                                # the USDT bridge's gate (shown only when Journear's listing has it) and its hub calls,
                                # the Sodax page's form rendered with the gate open and shut (a closed pair resets),
                                # the approval and send steps on a chain Journear's demo doesn't sign on,
                                # the check that a built swap or bridge belongs to the signed-in wallets, the mainnet
                                # demo state and the plain-language mainnet refusals, the bridge (pairs, default and
                                # switch, limits and decimals, submit and status with a mocked Sodax), the tracker's
                                # stages and its "Hand it to Sodax" lines, the signed-out notice, Journear Passport's
                                # elements (sign-in card, chip, alerts, mark) and that journear.css stays scoped
                                # and passes WCAG AA, and NEAR: its config, the guestbook text rule, untrusted
                                # messages (made safe, rendered as text), key and guestbook reads against a fake RPC,
                                # the delegate action's bytes and nonce, activation, the near_account_unrecorded
                                # retry, NEP-413 checking, the relayer's errors; which error sentence shows (the SDK's
                                # userMessage or the sample's), the sign-in results the user chose (login_cancelled),
                                # and the check-in's gate (hidden unless Journear offers free network fees) and panel
npm run build                   # production build into dist/
```

`.env.local` is gitignored. It holds:

| Variable | Used by | What |
|---|---|---|
| `VITE_HANA_PUBLISHABLE_KEY` | page | Your `pk_test_…` key |
| `VITE_HANA_ENVIRONMENT` | page | `sandbox-dev` (NEAR testnet), the environment this sample uses (`HANA_ENVIRONMENTS` lists what SDK 0.8.0 ships: `sandbox-dev` only) |
| `VITE_BASE_SEPOLIA_RPC` | page | Optional: your own Base Sepolia RPC (default `https://sepolia.base.org`) |
| `VITE_BASE_RPC` | page | Optional: your own Base mainnet RPC (default `https://mainnet.base.org`) |
| `VITE_ARBITRUM_RPC` | page | Optional: your own Arbitrum One RPC (default `https://arb1.arbitrum.io/rpc`, Offchain Labs' public one, as in Sodax's config) |
| `VITE_SONIC_RPC` | page | Optional: your own Sonic mainnet RPC (default `https://rpc.soniclabs.com`) |
| `VITE_STELLAR_HORIZON` | page | Optional: your own Stellar mainnet Horizon (default `https://horizon.stellar.org`) |
| `VITE_STELLAR_SOROBAN_RPC` | page | Optional: your own Stellar mainnet Soroban RPC (default `https://rpc.ankr.com/stellar_soroban`, the one Sodax's config uses) |
| `VITE_NEAR_RPC` | page | Optional: your own NEAR testnet RPC (default `https://test.rpc.fastnear.com`; `https://rpc.testnet.near.org` stays as fallback). The NEAR step reads the user's key and the guestbook there |
| `VITE_NEAR_GUESTBOOK` | page | Optional: the guestbook the NEAR step writes to (default `hana-id-guestbook-dev1.testnet`, Journear's on sandbox-dev). Must be a `.testnet` account, else the step writes nothing; Journear's relayer pays only for the contracts Journear allows |
| `VITE_HAS_BACKEND` | page | Optional: `true` or `false`, whether the backend (`npm run server`) answers at `/api`. Default: on under `npm run dev`, off in a production build (below) |
| `HANA_APP_ID` | server | Your `app_…` id. It is the token's `aud`, not the publishable key |
| `HANA_IDENTITY_ISSUER` | server | `https://hana-id-api-sandbox-dev.tingtc.workers.dev/v1/identity` on sandbox-dev |
| `HANA_IDENTITY_PINS` | server | Optional, comma-separated key thumbprints |

The public mainnet endpoints are rate-limited and fine for a demo. For anything busier, use your own RPC provider: the
same three variables. The balances, Sodax's transaction building (`new Sodax({ chains: … })`) and Journear's Sodax
providers all read the same nodes.

### A build with no backend

`npm run build` makes static files, and a static host has nothing behind `/api`. So in a production build the Identity
token page (step 4) replaces "Send to backend" with a note: "This hosted demo has no backend, so there is nothing here
to send the token to. The README shows how to verify it on a server…". Getting and decoding the token, email sharing
and the server code beside the step stay. To verify a token on a server, run the sample locally (`npm run dev` and
`npm run server`), or lift `server/verify.ts` into your own backend (`docs/integration.md` section 15).

`VITE_HAS_BACKEND` overrides the default either way (`src/identity/backend.ts` `hasBackend`): build with
`VITE_HAS_BACKEND=true` if your host does route `/api` to the backend (or to try the build with `npm run preview`, which
uses the dev proxy), and set `VITE_HAS_BACKEND=false` to see the hosted page under `npm run dev`. It is read at build
time: restart or rebuild after changing it.

### When a service is busy

The demo runs on free tiers and public endpoints, so now and then Journear's API, Sodax or a public RPC limits it. Every
such failure shows the same notice, "**The demo is busy right now.** Please try again in a few minutes.", with the
code, reason and request ID (or the service's own message) in small print under it, and "Copy details for support"
for Journear's errors. The page never retries by itself: trying again is the user's click. What counts
(`src/hana/errors.ts` `isBusy`, shown by `BusyNotice` in `src/ui/Notice.tsx`):

| Source | Counts as busy |
|---|---|
| Journear | `rate_limited` (apart from the longer limits below); `api_unavailable` with no `data.reason`, or `email_match_unavailable` / `path_unconfirmed`, or (NEAR's relayer) `relayer_busy` / `relayer_unavailable` / `near_unavailable` / `near_rpc_unavailable` / `rate_limiter_unavailable` / `directory_unavailable`; `identity_unavailable` with no reason |
| Any HTTP answer | 429 and 503: a `status` on the error, its `data`, its `response` or a `cause`, or in the message ("Horizon answered 429", viem's "Status: 503") |
| Sodax | The page's own pause after Sodax failed (`SODAX_UNAVAILABLE`, `src/sodax/cooldown.ts`), a failure with code `429` or `503`, "too many requests" |
| Any message | "rate limit", "quota", "service unavailable", "temporarily blocked" |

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
to, or a new Google user who didn't share the email address) gets a calm note, the last one pointing at "Continue with
email". `link_pending` keeps the error notice and says from when the sign-in can open the wallet.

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
shown in Journear's export window, not returned to the page (`exportKey()` has already resolved by then), so the Wallet
page also states it up front.

### Signed out by Journear

A user can sign this device out of the app from Journear's own page (Passport Home), from another device ("log out other
devices"), or by signing in to the app again in another tab. An open tab then ends its session within about a minute,
and Journear tells the page why: the `disconnect` event has `reason: 'signed_out'` (SDK 0.3.1), and a request refused for
it rejects with 4900 and `data.reason: 'signed_out'` (the guide's sections 3 and 4). The vault is fine, so the sample
asks for a new sign-in, not a reload: "**Signed out.** You were signed out on this device (from Passport Home, another tab
or another device). Sign in again." with a link to Connect, on every page, until the user signs in again
(`src/ui/SignedOutNotice.tsx`, listening with `useHanaEvent('disconnect', …)`). A refused request's error box says the
same (`src/hana/errors.ts`, `4900:signed_out`). A `disconnect` without a reason shows no notice, and a plain 4900 keeps
"The connection to Journear was lost. Reload the page and sign in again."

## The Journear SDK in `vendor/`

The `@hana-id/*` packages aren't on a registry yet, so Journear sends tarballs of one release and you commit them:

```
vendor/hana-id-core-0.8.0.tgz     always (the others depend on it); @hana-id/core/near: the NEAR borsh codec, nearDelegateNonce
vendor/hana-id-web-0.8.0.tgz      createHana, the EIP-1193 provider, the Stellar signer, the NEAR signer (hana.near), gas-free EVM actions (hana.evm)
vendor/hana-id-react-0.8.0.tgz    HanaProvider, useHana, useWallet, useIdentityToken, useEmailSharing, useMainnetDemo
vendor/hana-id-sodax-0.8.0.tgz    the Sodax wallet providers
vendor/SHA256SUMS                 check with: (cd vendor && shasum -a 256 -c SHA256SUMS)
```

Check them against Journear's checksums before you commit them (the guide's section 2: `shasum -a 256 *.tgz`).
`package.json` depends on them by path (`"@hana-id/web": "file:vendor/hana-id-web-0.8.0.tgz"`), so every install gets
the same bytes, and plain `npm install` installs all four (the guide's `npm install ./hana-id-core-0.8.0.tgz …` lines
are how you add them to your own app). Install all four together: `@hana-id/web` and `@hana-id/sodax` depend on
`@hana-id/core`, and npm would otherwise look for it on the registry. `@hana-id/sodax` also needs the `@sodax/types`
your `@sodax/sdk` pins (2.4.0 here).

These are SDK **0.8.0**: packed from Journear's hana-id repository at the release tag `sdk-v0.8.0` (commit
`732c8273`) with its own steps (`pnpm run pack:check`, then `pnpm pack` per package), with `vendor/SHA256SUMS` beside
them (core `3ec96fe4…`, web `9bdf02e6…`, react `531a390a…`, sodax `2fa59d58…`). 0.8.0 isn't on a registry yet: until
it is, the files in `vendor/` are the ones to use. Over 0.7.0, `@hana-id/core` gained `dist/removal-text.*`,
`reviewed-programs.*`, `sodax-deposit.*`, `sodax-hub-assets.*` and `sodax-own-addresses.*`; web, react and sodax have
the same files.

**`vendor/next/`: a preview, for the wallet-kit example only.** `hana-id-core`, `hana-id-web` and `hana-id-sodax`
packed the same way from Journear's `next` branch at commit `df2110a9` (2026-12-17, not a release), with their own
`vendor/next/SHA256SUMS` (core `31c29820…`, web `2a1d4558…`, sodax `178c61e6…`). They add Journear Passport's Solana
and Sui wallets for Sodax apps (`@hana-id/sodax/solana`, `/sui`) and `hana.sui.publicKey`. Inside they still say
0.8.0, so tell them from the release by path and checksum, not by version. Only `examples/sodax-wallet-kit` uses
them (its README, "Solana devnet and Sui testnet"); this app stays on the 0.8.0 release above.

**`vendor/next/hana-id-*-next-1db85ace.tgz`: the Sonic preview, for this app's hand test (S6).** All four packages,
packed from Journear's `next` branch at commit `1db85ace` (2026-12-21, not a release) with `pnpm run pack:check`, then
`pnpm pack` per package, listed in `vendor/next/SHA256SUMS`. Inside they say 0.10.0, but they are **not** the 0.10.0
release: that tag comes after the Sonic work ships, and its tarballs then replace the four in `vendor/` the usual way.
They are what tells this app about Sonic: Journear names Sonic (146) in `hana.mainnetDemo.evmChains`, and sends the
S and USDT prices, only to SDK 0.10.0 and later.

The **dev switch**, clearly not for a partner's app: `npm run sdk:next` installs the four preview tarballs over
`node_modules` without touching `package.json` or `package-lock.json` (`npm install --no-save`), and clears Vite's cache;
`npm run sdk:release` (`npm ci`) puts the 0.8.0 release back. Committed code always builds and tests on the release.
On the preview, one test differs, as the 0.10.0 notes say: a `4001` with no reason now reads "Not signed. Try again."
(`test/errors.test.ts`), which the 0.10.0 vendoring will take up.

0.8.0 over 0.7.0 (the guide's 0.8.0 release notes): code written for 0.7.0 builds as it is, and this sample's
typecheck and tests passed on 0.8.0 before any other change. The one addition is **passkey sign-in**, off until
Journear switches it on for the app: the Connect page words the new `loginProgress` step `passkey` with the guide's
words ("Use your passkey"). Nothing else changed for a page.

The same change moved the sample to **`@sodax/sdk` 2.4.0** and **React 19** (2026-12-17). Two things in 2.4.0 touch
this sample. The bridge status has a new answer, `source: 'mpcRelay'`, for chains behind Sodax's MPC relay (Cardano
and others). `src/sodax/bridge.ts` reads it (settled once minted on the hub), though Base and Stellar never answer that
way. 2.4.0's `createIntent` also checks, before it builds, that the receiving Stellar account exists and has the
trustline. The Sodax page already asks for the trustline first. The unsigned requests the sample builds are byte for
byte the same as on 2.2.0, apart from the random intent id.

Earlier: 0.7.0 (tag `sdk-v0.7.0`, commit `e907409b`). This sample went from 0.5.2 straight to 0.7.0 (0.5.3 was never
vendored here; there is no 0.6.0).

0.7.0 over 0.5.2 (the guide's 0.5.3 and 0.7.0 release notes): code written for 0.5.2 builds as it is, and this
sample's typecheck and tests passed on 0.7.0 before any other change. What changed for a page:

- **Quiet sign-in.** Once Journear's sign-in window has closed itself, Journear's card at the bottom right shows
  nothing while the wallet loads; it appears only when there is something to say (a repeat sign-in, a slow one, one
  that failed). The page's own loading state is what the user sees: `hana.walletLoading` is true from that moment until
  the sign-in ends (`status` stays `logging_in`), with the `walletLoadingChanged` event, `hana.walletReady()`, and
  `useHana().walletLoading` in React. This sample uses it twice: the session chip says **Signed in** (still busy) while
  the wallet loads (`src/App.tsx` `statusChip`), and the Connect page stops asking the user to finish in the window,
  keeping its progress list and **Cancel sign-in** (`cancelLogin()` still ends the sign-in after the window has gone).
  The SDK also says "Signing in…" and "Signed in." to screen readers from a hidden element it adds to the page. The
  session chip is already a status element that says the same, so this sample turns the SDK's off (`announce: false`
  in `src/hana/config.ts`), as the guide asks of a page that announces sign-in itself.
- **A repeat `login()` joins the running sign-in** instead of rejecting the first with `login_cancelled` (the same for
  `eth_requestAccounts` and `hana.stellar.getAddress()`); a call with another method or email hint still replaces it.
  This sample shows no sign-in buttons while a sign-in runs, so a repeat click can't happen here; the wallet kit
  example's second Connect is the common case (its README).
- **Signing while the wallet loads waits for the wallet** instead of failing with 4100. This sample's signing pages
  open only once the user is signed in (`status` `logged_in`), so nothing changes in them; the swap's note in
  `src/sodax/swap.ts` still holds (a signing call made after an await opens Journear's window outside the click).
- **Sign-out holds across a reload.** `logout()` (and a wallet library's disconnect) writes a small mark in the page's
  own localStorage (`hana.signed-out.…`, no user data) before telling Journear, and removes it once done; a page that
  starts and finds one finishes the sign-out before anything else and starts signed out.
- `loginProgress` has two more steps, `wallet_found` and `wallet_new`, when Journear has switched instant sign-in on.
  The Connect page words them with Journear's own words ("Loading your wallet", "Creating your wallet").
- Opt-in, not used here: addresses before sign-in finishes (`unconfirmedAddresses: 'read-only'`, only once Journear
  switches the app on). From 0.5.3: `error.userMessage` for `api_unavailable` with `share_unconfirmed` has its own
  sentence, which this sample's notices show as they show every `userMessage`.

Nothing in this sample was a workaround for the old behaviour, so nothing was removed: its sign-in buttons were
already hidden during a sign-in (not disabled to avoid a `login_cancelled`), and no page retried a 4100.

**Upgrading from 0.7.0 to 0.8.0** (the guide's steps, in short): the same steps as below, then add `'passkey'`
wherever a page lists every `loginProgress` step.

**Upgrading from 0.5.2 to 0.7.0** (the guide's steps, in short): replace the four tarballs together, check them against
the new `SHA256SUMS` (`(cd vendor && shasum -a 256 -c SHA256SUMS)`), run `npm install`, and clear Vite's cache (delete
`node_modules/.vite`, or start `npm run dev -- --force`). Nothing else has to change; `walletLoading` is optional.

0.5.2 over 0.5.1 (the guide's 0.5.2 release notes): **one behaviour changed**, and code written for 0.5.1 builds as
it is.

- A Journear Passport window opens only in the user's click. `login()`, `linkAccount()`, `eth_requestAccounts`, the
  Stellar Wallets Kit module's `getAddress()` and `requestEmailSharing()`, called outside a click (a wallet library
  restoring a connection when the page loads, for example), open no window even where the browser allows popups for
  the site: Journear Passport shows its "Sign in with Journear Passport" button on the page instead. Signed in, those
  calls answer at once, as before.
- A sign-in window that has lost its link to the page (the tab was closed or reloaded before it loaded) now says "This
  window lost its link to the app" and "Close this window and start again from the app." The error the page gets is
  the same (`coop_blocks_popup`); that window page is served by Journear's hosted side, so it shows there once that
  side is updated.

**Upgrading from 0.5.1 to 0.5.2** (the guide's steps, in short):

1. Replace the four tarballs together, check them against the new `SHA256SUMS`, run `npm install`, and clear Vite's
   cache (delete `node_modules/.vite`, or start `npm run dev -- --force`), or it keeps serving the old SDK.
2. If you start a sign-in, a link or email sharing from anything other than a click (an effect on page load, a timer),
   move it into the click, or, for a connection restored on page load, check `hana.addresses` first. This sample calls
   them only in clicks, so nothing changes in it; `examples/sodax-wallet-kit/`'s add-on checks `hana.addresses` (its
   README, "Signing out").
3. Nothing else: everything else behaves as in 0.5.1. This sample built and passed its tests on 0.5.2 before any other
   change.

0.5.1 over 0.5.0 (the guide's 0.5.1 release notes): **one behaviour changed**, and code written for 0.5.0 builds as
it is.

- A disconnect on EVM now signs the user out. `hana.ethereum` answers `wallet_revokePermissions` naming `eth_accounts`
  (what wagmi's `disconnect` sends) by doing what `hana.logout()` does, and returns `null` (0.5.0 answered 4200, so a
  disconnect only forgot the connection on the page, and the next connect came back at once with the same account).
  The user has one sign-in for every chain, so it signs them out of Stellar and NEAR on your site too, in every tab.
  The next connect opens the sign-in window, where Google shows its account chooser.
- `eth_accounts` and `eth_requestAccounts` asked while a sign-out is running wait for it (5 seconds at most), so a
  connect right after a disconnect normally asks for a new sign-in. After that wait the sign-in window can't open from
  the click, so Journear Passport shows its sign-in button in the page instead.
- From Journear's side, with every SDK version, once Journear's hosted side is updated (on the hosted test environment,
  from 2026-12-03): `await hana.logout()` finishes as soon as this device is signed out, and Journear's servers are
  told right after; before that update a sign-out also waits for the servers. Rarely, `logout()` rejects with
  `storage_unavailable` and `data.reason: 'logout_incomplete'` (the browser kept the saved sign-in and Journear
  couldn't be reached): the user is signed out in that tab, and the Connect page's "Log out" shows the SDK's sentence
  (`userMessage`) like any other error.

**Upgrading from 0.5.0 to 0.5.1** (the guide's steps, in short):

1. Replace the four tarballs together, check them against the new `SHA256SUMS`, run `npm install`, and clear Vite's
   cache (delete `node_modules/.vite`, or start `npm run dev -- --force`), or it keeps serving the old SDK.
2. If your "Disconnect" calls wagmi's `disconnect` (or anything else that sends `wallet_revokePermissions` for
   `eth_accounts`): it now signs the user out of your site, in every tab and on every chain, and the next "Connect"
   asks them to sign in again. To keep them signed in, don't call wagmi's `disconnect`: hide the wallet on your side
   instead. This sample's main app doesn't use wagmi, so nothing changes in it; `examples/sodax-wallet-kit/` does (its
   README, "Signing out").
3. Nothing else: everything else behaves as in 0.5.0. This sample built and passed its tests on 0.5.1 before any other
   change.

0.5.0's later builds added one EIP-6963 announcement per page (`hana.eip6963`), `hana.destroy()` and
`hana.destroyed`, the Stellar Wallets Kit module's `productId` option and `JOURNEAR_PASSPORT_MODULE_ID`, typed sponsor
reasons, and closer plain sentences in `userMessage`.
0.5.0 over 0.4.1: **nothing breaks** (this sample built and passed its tests on 0.5.0 before any other change).
New: gas-free EVM actions, `hana.evm.sendSponsored({ chainId, calls })`, `hana.evm.sponsorship(chainId)` and
`hana.evm.sponsoredChains` (Journear pays the network fee for calls it has allowed for the app; off until Journear
turns it on, and no environment offers it yet), with EIP-5792 `wallet_sendCalls`, `wallet_getCallsStatus` and
`wallet_getCapabilities` on `hana.ethereum` doing the same for viem and wagmi; every error carries `userMessage`, a
plain sentence to show the user (`message` stays the developer's), and `userMessageFor(code, data)` gives it for a code
read elsewhere; the packages carry licences (web, react and sodax Apache-2.0; core Journear's BSL 1.1 for now). The
sample uses all three: its error notices show `userMessage` ([above](#when-a-service-is-busy)), and the Sign page has a
"Check in with no network fee" example that appears only when Journear offers it ([below](#check-in-with-no-network-fee)).
0.4.1 over 0.4.0: the Journear Passport names (the wallet pickers show "Journear Passport"; codes and symbols
unchanged, so match on codes, never on messages, as this sample does), the user's shared name (`hana.getProfile()`,
`useProfile()`), the NEAR relay's refusals carry `transactionHash`, `nearReason` and `retryAfterS`, and the
wallet-picker icon is Journear's new mark. 0.4.0, over 0.3.1, added a **NEAR wallet**: `hana.near` (`accountId`,
`publicKey`, `signTransaction`, `signDelegateAction`, `signMessage`, `relay`, `activate`), `hana.addresses.near` and
`hana.exportKey('near')` (the React hook's `exportKey` is typed for Stellar and EVM only; call
`client.exportKey('near')`). Nothing in an app written for 0.3.x has to change, and `@hana-id/react` has no NEAR hook:
use `useHana().client.near` and `useHana().addresses.near`, as the NEAR step does. 0.3.1 added `disconnect`'s `reason:
'signed_out'` (Journear signed this device out: the sample's "Signed out" notice, below) and `launcher`'s `clickable`;
nothing in an app written for 0.3.0 has to change. 0.3.0 added email sharing (`useEmailSharing()`,
`hana.requestEmailSharing()`), Journear's live mainnet demo prices (`hana.mainnetDemo.prices`) and `useMainnetDemo()`.
After replacing the tarballs, run `npm install` and restart `npm run dev` with `--force` (or delete
`node_modules/.vite`): Vite's pre-bundled copy of the old SDK otherwise keeps being served.

### Dependency warnings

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
| Every error box | 13 "Errors" and "Getting help": the error code, `data.reason`, the API request ID (`error.requestId`) and the Support ID, with a "Copy details for support" button |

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

Not with these tarballs. The 0.5.2 `@hana-id/web` knows one environment, `sandbox-dev` (`HANA_ENVIRONMENTS`), and
`createHana` throws for any other name. hana-id's local stack (`apps/e2e`, env `local-e2e`, the only place gas-free
actions run today, on a mocked chain 31337) deliberately keeps its env out of the packed SDK and builds its own pages for
its Playwright suite. Running this sample against it would need a `@hana-id/web` tarball built with that env, the stack
up, `http://localhost:5173` allowed for a local app, and chain 31337 in this sample's `evm.chains`; hana-id's own
end-to-end tests (`apps/e2e/tests/evm-sponsor.spec.ts`) cover that path instead.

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

## The mainnet demo (steps 6 and 7)

Sodax runs on **mainnet only**: its hub is Sonic mainnet and every spoke (Base, Arbitrum, Stellar, …) is a mainnet deployment.
There is no Sodax testnet. A test app's Journear keys, on the other hand, sign for test networks only. To show a real
swap anyway, Journear runs a **sandbox-only "mainnet demo"** exception, which Journear staff turn on per test app (off by
default; on for Journear's hosted demo and, during the pilot, for your app on `sandbox-dev`; you can't set it in the
portal, and it doesn't exist in production). Under it
(`docs/integration.md` section 12):

- Journear signs on **Base (8453)** and **Stellar's public network** for that app, and on **Arbitrum (42161)** for SDK 0.9.0
  and later (this app is on 0.8.0, so the page says Journear will refuse on Arbitrum until the SDK moves; see
  [Arbitrum](#arbitrum-42161)), and on **Sonic (146)** under its own switch for SDK 0.10.0 and later; every request
  through Journear's window, never auto-approved;
- each transaction may move **at most $9.99, fee included**, valued by Journear with its own, deliberately high prices for
  ETH, XLM, USDC and EURC (not the page's price source);
- Journear's window shows a red banner, **"Real funds, test custody: these funds may be lost"**, the request's value and
  the wallet's balance. The pages show the same red warning.

**What the page learns.** `useMainnetDemo()` (`@hana-id/react`) gives `{ demo, known }`. `demo` is `hana.mainnetDemo`:
the rules the vault announced (`evmChains: [8453]`, the Stellar passphrase, `txCapUsd: '9.99'`, `txCapUsdMicros`, the
fixed table's review and expiry dates and `prices`, the prices in force), or `null`. `known` is false until
`hana.ready` resolves, so `known && !demo` is off, and `!known` is not known yet. Balances and Sodax swap show it
under the red warning: on, the networks, the cap and **the prices in force with their source** (each asset `live` or
`fixed`; live is CoinGecko's market price plus 5%, rounded up, within a band per asset, and `fixed` is Journear's reviewed
table); off, why every mainnet signature will be refused; not known yet, "checking".

**Refusals** come before any window, with nothing signed, and each has its own message
(`src/hana/mainnetDemo.ts` `refusalText`, shown by `SigningError` in `src/ui/MainnetNotices.tsx`):

| `data.reason` (code `4100` unless noted) | Meaning | What the page says / does |
|---|---|---|
| `mainnet_not_allowed` | The demo is off for the app, or the request names another mainnet | "Mainnet signing is off for this app", or which networks the demo covers |
| `mainnet_demo_over_cap` (`data.usd`, `data.capUsd`, strings such as `"$12.40"`, rounded up) | Journear values the request above the cap | Journear's value against the cap, and a "Use … instead" button with Journear's own max (or the amount scaled by Journear's value) |
| `mainnet_demo_unknown_call` | Journear can't tell how much the request could move | "Journear couldn't value this request", with the support details. On a bridge: Journear's vault can't value bridges yet (support is being added), nothing was signed, use Swap above |
| `mainnet_demo_unpriced` | It moves an asset Journear has no price for | Journear prices ETH, XLM, USDC and EURC only |
| `mainnet_demo_prices_stale` | Journear's price table expired | Nothing is signed until Journear reviews it: tell Journear |
| `mainnet_demo_unconfirmed` (code `api_unavailable`) | The vault couldn't confirm with Journear's API that the demo is still on | Try again in a few seconds |

**"Max" uses Journear's own numbers.** `hana.mainnetDemo.prices` gives the prices the vault values with, so the page
values a swap the way Journear does (the amount at `prices.assets[sym].usdMicros`, plus the most the fee can cost in the
native asset) and compares with `txCapUsdMicros` before the click. "Max" is the most that fits, fee included, with a 2%
margin for prices moving between the read and the click, and never more than the wallet can spend after gas
(`src/swap/limits.ts` `hanaMaxAmount`). The swap page shows Journear's price, source and value next to the amount. If the
vault sends no prices (`prices === null`, an older vault), the page falls back to its earlier behaviour: "Max $9" and
the cap check by Sodax's oracle, and after a refusal the amount scaled by Journear's value (`amountUnderCap`).

| | Any test key | Needs the demo on for the app |
|---|---|---|
| Balances on Base and Stellar, USD values, trustline status | yes | |
| Read-only preview of any public address pair (signed out) | yes | |
| Live Sodax quotes, "Max", Sodax's minimum (about $1) | yes | |
| ERC-20 allowance check, the unsigned `approve` | yes | |
| Building the swap intent (`createIntent({ raw: true })`), both directions | yes (Stellar: the account must hold the input, Sodax simulates it) | |
| Add USDC / EURC trustline (Stellar `change_trust`) | | yes |
| Approve USDC / EURC on Base | | yes |
| Sign and send the swap, either direction, then Sodax's status and the balance watch | | yes |
| Bridge limit, allowance check, building the bridge (`createBridgeIntent({ raw: true })`) | yes (Stellar: the account must hold the input) | |
| Sign and send a bridge | | yes, and a vault that can value bridges (below) |
| Journear's Sodax provider on Base Sepolia (0 ETH self-transfer) | yes (needs Base Sepolia ETH) | |

### Demo script

1. Sign in on Connect (step 1), with a Google account Journear has added as a test user (or by email, if it is on for the
   app). Open Balances (step 6): both wallets show zero, and Stellar says "Not on Stellar mainnet yet".
2. Fund the wallet, **less than $10 in total**:
   - about $5 of **ETH on Base** to the EVM address (copy it from the Base card), from any wallet or exchange that
     withdraws to Base;
   - about **5 XLM** to the Stellar address. 1 XLM creates the account, each trustline locks 0.5 XLM more, and the rest
     pays fees.
3. Press **Refresh**: ETH and XLM appear with their USD values. USDC on Stellar shows "No trustline": press **Add USDC
   trustline** and approve in Journear's window (a Stellar mainnet signature, under the demo).
4. Open Sodax swap (step 7). **Base → Stellar**, pay **ETH**, receive **USDC** (or XLM). Press **Max** (the most
   Journear's $9.99 limit lets through at Journear's own prices), or type an amount; the quote updates as you type. Check "you
   receive about" and the USD estimate.
5. **Build swap**: the page checks what the swap needs (trustline, balance, Journear's $9.99 cap by Journear's own prices) and
   builds the intent; it shows what is sent, the minimum received and the intent hash.
6. **Swap with Journear**: Journear's window opens with its value of the swap; approve. If Journear still values it over $9.99 (the
   fee or the prices moved), nothing opens: the page shows Journear's value and a "Use … instead" button; press it, build
   again and swap. The page links the Base transaction (Basescan), hands it to Sodax,
   and shows Sodax's status (relay, the intent on Sonic, the solver) while it polls your USDC balance on Stellar. If
   Sodax can't be reached or doesn't take the hand-off, the step says the transaction is already sent and the status
   keeps checking, with Sodax's own words in small print under it.
7. When the USDC arrives (usually a minute or two) the Stellar card highlights it with `+…`. If it takes longer, the page
   says "Still settling" and keeps checking; after 15 minutes it stops and offers "Keep watching".
8. **New swap**, switch to **Stellar → Base**, pay USDC (or XLM), receive ETH, and swap back the same way
   (stellar.expert links the Stellar transaction).

**Bridging USDC.** This needs Journear's vault to value bridges; until that ships, step 12 stops with the plain refusal and
nothing moves (the swap flow above still works).

9. On Sodax swap, choose **USDC** on both sides, either direction: the switch appears, on **Bridge**. Check "you receive
   exactly" and "Sodax can bridge up to".
10. Type an amount, or press **Max** (the most Journear's limit lets through, never more than Sodax's limit).
11. **Build bridge**. From Base, Arbitrum or Sonic, approve USDC in Journear's window first if the allowance is short;
    from Stellar there is no approval. To Stellar, the USDC trustline has to exist (the balances panel adds it).
    Sonic works both ways, to and from Base, Arbitrum or Stellar, once Journear signs on Sonic (SDK 0.10.0); Arbitrum
    once Journear signs on it (SDK 0.9.0). Before that the page says Journear will refuse.
12. **Bridge with Journear** and approve. The page hands it to Sodax and shows "Relaying", then "Settled on Sodax's hub".
13. Keep watching: only the destination balance going up ends it, usually within a few minutes. **New bridge** resets.

To try it as a swap instead, press **Swap** on the switch; changing the token or the direction goes back to Bridge.

Afterwards, move what's left to a wallet you control: these keys are test custody.

### How it works

- **Quote** (`src/sodax/swap.ts` `quote`): `sodax.swaps.getQuote` for the pair and amount. Read-only, live mainnet
  prices. Below about $1 of input Sodax's solver answers `-23` "Input amount too low"; Sodax publishes no minimum, so
  the page shows a $1.05 hint and lets the quote decide.
- **The cap** (`src/swap/limits.ts`): with `hana.mainnetDemo.prices`, `checkHanaCap` values the amount and the most the
  fee can cost (0.00005 ETH or 0.5 XLM, `GAS_RESERVE`) at Journear's prices; above Journear's cap (`txCapUsdMicros`, $9.99) the
  page won't build. Journear re-values every request and has the last word: after `mainnet_demo_over_cap` the page offers
  Journear's own max (or, without prices, scales the amount by Journear's value). "Max" (`hanaMaxAmount`) is the most Journear's cap
  lets through at those prices with a 2% margin, within what the wallet can spend after gas. Without prices, it is the
  least of about $9 worth (Sodax's oracle) and what the wallet can spend.
- **Approval** (`checkApproval`): USDC and EURC on Base need an ERC-20 allowance for Sodax's asset manager:
  `sodax.swaps.isAllowanceValid` and, when it's short, the unsigned `sodax.swaps.approve({ raw: true })`, sent with
  Journear's provider in its own click. ETH and Stellar inputs need none.
- **Build** (`buildSwap`): `sodax.swaps.createIntent({ raw: true })` with the user's Journear address on the source chain as
  the payer and their other Journear address as the receiver. On Base it is a call to Sodax's asset manager; on Stellar a
  simulated, assembled Soroban transaction (which needs the account to hold the input, and pins its sequence number).
- **Whose swap** (`checkBuiltFor`, `src/swap/owner.ts`): a built swap belongs to the wallets it was built for. Signing
  in or out, switching account or leaving the preview throws it away, and right before the signature the click checks
  the transaction's sender and the intent's encoded source and destination (`encodeAddress`) against the signed-in
  Journear addresses; on any mismatch it signs nothing and asks to build again.
- **Sign** (`sendSwap`): in the click, `createSodaxEvmProvider(client, { chainId: 8453 }).sendTransaction(tx)` or
  `createSodaxStellarProvider(client, { networkPassphrase: pubnet, … }).signAndSendTransaction(tx)`. The Stellar
  provider passes the pubnet passphrase on each signature, so `createHana`'s own `stellar` network stays the testnet for
  the Sign page.
- **Deliver** (`submitToSodax`, `swapStatus`): what `sodax.swaps.swap()` does after signing: `sodax.api.swaps.submitTx`
  (Sodax's backend relays and asks the solver), falling back to `relayTxAndWaitPacket` and `postExecution` from the
  page; then `sodax.swaps.getDetailedStatus` until it's solved, and `getSolvedIntentPacket` for the delivery
  transaction. `src/swap/useSwapTracker.ts` polls that and the destination balance every 6 seconds.

`sodax.swaps.swap({ raw: false, walletProvider })` does build, sign and deliver in one call, but it awaits the allowance
check and simulation before it signs, so Journear's window would open outside the click (unless you call
`hana.prepareApproval()` first). Building first keeps the click instant and lets the page show the transaction.

### The bridge (USDC ⇄ USDC)

Sodax's bridge carries USDC between Base, Arbitrum, Stellar and Sonic through a shared vault on its hub: 1:1 after the
decimals change, no solver, no slippage, no deadline and no $1 minimum. USDC qualifies among this sample's tokens, and
USDT between Base, Arbitrum and Sonic once Journear lists it ([below](#the-usdt-bridge)): EURC has a separate vault per
chain, so EURC pairs are swap-only (`src/tokens.ts` `isBridgePair`, with `sodax.bridge.isBridgeable` deciding).

- **Mode** (`src/swap/flow.ts`): a Bridge/Swap switch appears only for USDC ⇄ USDC, on Bridge by default. The user's choice
  lasts as long as the pair; another token or the opposite direction goes back to the default, and every other pair is
  forced to Swap, but a USDT bridge, which has no swap (`hasFlowChoice`). The mode is part of the key that throws away a
  built transaction.
- **Amount and limit** (`src/swap/limits.ts`): `bridgeOutput` is the 1:1 result (7 → 6 decimals rounds down). `bridgeLimit`
  (`src/sodax/bridge.ts`) reads `sodax.bridge.getBridgeableAmount`, once per pair and again when building, and
  `withinBridgeLimit` compares in the limit's own `decimals`. No limit read, no build.
- **Approval** (`checkBridgeApproval`): USDC on Base or Arbitrum gets the same ERC-20 approval flow as swaps, to Sodax's
  asset manager on that chain (an earlier swap's allowance counts). USDC on Sonic is approved for the user's own router wallet (`sodax.bridge.isAllowanceValid`, then
  the approval, then the build; see Sonic below). A Stellar source needs none, and `sodax.bridge.approve` is never called for one: it would build a
  trustline. Bridging to Stellar keeps the swap's trustline blocker.
- **Build** (`buildBridge`): `sodax.bridge.createBridgeIntent({ raw: true })`, before the click.
- **Whose bridge** (`checkBridgeBuiltFor`, `src/swap/owner.ts`): there is no intent, so the click checks `tx.from`, decodes
  the recipient from the last hub call in `relayData.payload`, and checks the signed transaction carries that payload.
- **Sign** (`sendSwap`): the same providers as a swap, in the click. `sodax.bridge.bridge()` would await first and open
  Journear's window outside the click.
- **Deliver** (`submitBridge`, `bridgeStatus`): `sodax.api.bridge.submitTx`, with the whole `relayData` (swaps send only
  `.payload`), falling back to `relayTxAndWaitPacket`. `src/swap/tracker.ts` then polls `sodax.bridge.getDetailedStatus`
  and the destination balance. Polling respects the page's Sodax pause (`src/sodax/cooldown.ts`). Sodax's `executed` means
  **settled on the hub only**; the balance going up is what says it arrived.

**If a bridge fails, there is no automatic refund.** Swaps return the input if the intent expires unfilled; a bridge that
fails after it is sent can stay on Sodax's hub until someone moves it. The page says so: reach the funds with the wallet's
key (Wallet page, "Export private key") or through Journear support with the Support ID and the transaction link. Journear's demo
cap still applies per transaction, so that is the most one bridge can put at risk here. (Sodax's `sodax.recovery` signs a
message Journear's mainnet demo can't value, so under the demo the key export is the way.)

### Sonic (146)

Sonic, Sodax's hub, is a network of its own on the page since S6: swaps of S, wS, USDC, USDT and WETH from and to Base
and Stellar, and the USDC bridge both ways. Sonic ⇄ Solana and Sonic ⇄ Sui are left out (D1204's first switch-on).

- **Config** (`src/hana/config.ts`): `evm.chains` gains `{ id: 146, rpcUrl }` (Sonic Labs' public RPC unless
  `VITE_SONIC_RPC` is set); Sodax reads Sonic through the same RPC (`src/sodax/sodax.ts`), and Journear signs on it
  through `sonicMainnetProvider` (`src/sodax/providers.ts`). Journear signs there only when its demo names 146, which it
  tells SDK 0.10.0 and later only (the `vendor/next` preview above); until then the page says, before the click, that
  Journear will refuse, and Journear refuses before any window (`4100`).
- **Approval** (`checkApproval`, `src/sodax/swap.ts`): an ERC-20 from Sonic is checked with `sodax.swaps.isAllowanceValid`
  (the source part, `isSourceAllowanceValid`, is private in `@sodax/sdk` 2.4.0), then built with
  `sodax.swaps.buildApproveTxs`, the raw form of `swaps.approve` that can carry a **reset**: `approve(spender, 0)` first,
  mined before the new `approve`, when the token won't change one non-zero allowance into another. The spender is the
  Intents contract on Sonic. S needs no approval. The approval step says how many Journear approvals it takes
  (`src/swap/approval.ts`), and `sendApproval` sends them in order.
- **No partner fee, a 10-minute deadline, no padded gas**: no `swaps.partnerFee` or `bridge.partnerFee` is configured in the
  Sodax options and no `extras.partnerFee` is passed; the deadline is 600 s from the build; nothing sets a gas limit (Sonic charges 10% of the gas a
  transaction leaves unused), so Journear's provider fills it from `eth_estimateGas`, unpadded.
- **A swap to Sonic** pays the user's own EVM address on Sonic straight from the solver's fill, so the fill is the
  delivery (`deliveryTx`): there is no packet to wait for.
- **Bridge** (`src/sodax/bridge.ts`), USDC both ways, not yet confirmed live:
  - *To Sonic*: today's deposit from Base or Stellar. The hub's last call is a plain `transfer(to, amount)` on Sonic's
    USDC, and the click checks `to` is the user's EVM address (`src/swap/owner.ts` `bridgeRecipient`).
  - *From Sonic*: two Sonic transactions. First `approve` of the user's own router wallet (`sodax.bridge.isAllowanceValid`,
    then `bridge.buildApproveTxs`). Then the router's `route` (`sodax.bridge.createBridgeIntent`), which the click
    decodes: sent to Sodax's router with no S, first call `transferFrom(user, router wallet, amount)` on the USDC, then
    exactly the hub calls just checked (`sonicRouteMismatch`). The router wallet is read on its own when the bridge is
    built (`hubProvider.getUserHubWalletAddress`), and the build's `relayData.address` and the `transferFrom` must both
    name it. It is submitted nowhere: `route` runs those calls on
    the hub itself, so the page follows Sodax's status and the destination balance.
  - Every bridge, Base and Stellar included: its hub calls must be byte for byte the SDK's `buildBridgeData` template
    with no partner fee (`usdcBridgeTemplate`): approve and deposit into the sodaUSDC vault, withdraw the destination's
    hub asset at the 18-decimal amount, then the payout of exactly the amount the page shows. The vault, the hub asset
    manager and each network's USDC hub asset are pinned and held equal to the SDK's config by test.
  - USDT goes the same way through Sodax's USDT vault (`bridgeTemplate`), offered only once Journear lists it
    ([below](#the-usdt-bridge)).
- **Approvals read back**: before Journear is asked, the page decodes each approval Sodax built: exactly
  `approve(spender, amount)` on the input token from the user (0 for a reset), the spender being the Intents contract for
  a Sonic swap, the router wallet for a Sonic bridge, the asset manager on Base or Arbitrum (`approvalMismatch`). `isAllowanceValid`
  also checks that the receiving side is ready (a Stellar trustline, say), so it can ask for an approval that isn't
  strictly needed; it is still exact, so that costs one signature and nothing more.
- **A swap sent on Sonic** after Sodax's backend doesn't take it: no relay (it is already on the hub). The page waits
  for it to be mined on Sonic (`waitForTransactionReceipt` on the SDK's hub client; in 2.4.0 `spoke.verifyTxHash`
  answers at once for an EVM chain, so it doesn't wait) and, only if it succeeded, asks the solver with that hash
  (`postExecution`). The step then says "Sent on Sonic. Asked the solver to fill it."; a bridge from Sonic says "Sent on
  Sonic. Nothing to relay."
- **Balances and links**: the Sonic card reads S and each ERC-20's `balanceOf` for the user's EVM address
  (`src/balances/base.ts` `readEvmBalances`); transactions link to SonicScan. "Max" keeps 2 S back for gas.
- **Pickers**: with three networks the source and destination pickers replace the two-way switch; screen readers read
  their groups as "From" and "To" (`PICKER_LABELS`).

Not confirmed live: Journear's vault signing on 146 (its Sonic switch-on, and hana-id's bridge pieces D1 and D3), the
bridge both ways, the router's `route` and the reset against real chains, the Sonic fallback after a backend miss, and
the timing of a Sonic payout.

### Arbitrum (42161)

Arbitrum is wired everywhere Base is, as Journear's demo treats it (hana-id core `mainnet-demo.ts`, piece F3: "Arbitrum
signs exactly as Base does"): ETH and Circle's USDC (no EURC there).

| Route | Journear's rule (hana-id core, `origin/next`) |
|---|---|
| Swaps Arbitrum ⇄ Base, Arbitrum ⇄ Stellar | Arbitrum signs as Base, under the same cap and checks, its deposits bound to the user's own hub wallet under relay 23 (`mainnet-demo-arbitrum.test.ts`: the SDK's Arbitrum swaps, "a Base swap to Arbitrum and a Stellar swap to Arbitrum") |
| Swaps Arbitrum ⇄ Sonic | Under Sonic's switch: payouts on Sonic from Base, Arbitrum and Stellar; a swap from Sonic paying out on Arbitrum (`mainnet-demo-sonic.test.ts`, `sodax-sonic-payout.test.ts`) |
| USDC bridge Arbitrum ⇄ Base, Arbitrum ⇄ Stellar | "The USDC bridge between any two of Base, Arbitrum and Stellar" (`mainnet-demo-arbitrum.test.ts`) |
| USDC bridge Arbitrum ⇄ Sonic | Under Sonic's switch, once Sonic's USDC is off Journear's list awaiting the Tech Lead: a deposit on Arbitrum to the user on Sonic; from Sonic, the approval of the user's own router wallet, then `route` (`mainnet-demo-sonic-bridge.test.ts`) |
| USDT bridge Arbitrum ⇄ Base, Arbitrum ⇄ Sonic | [The USDT bridge](#the-usdt-bridge), below |

Arbitrum ⇄ Solana and Arbitrum ⇄ Sui are left out (Journear signs Arbitrum → Solana or Sui payouts, but nothing new is
added for Solana and Sui while they are paused).

- **Config**: `evm.chains` gains `{ id: 42161, rpcUrl }` (`https://arb1.arbitrum.io/rpc`, the RPC in Sodax's own config and
  the one Journear's window reads Arbitrum balances from, unless `VITE_ARBITRUM_RPC` is set); Sodax reads Arbitrum
  through the same RPC, and Journear signs through `arbitrumMainnetProvider`.
- **The SDK**: Journear names 42161 in `hana.mainnetDemo.evmChains` only to SDK 0.9.0 and later. This app stays on 0.8.0,
  so the page offers the Arbitrum routes and says before the click that Journear will refuse a request that starts on
  Arbitrum (`demoAllows`, the same gate as Sonic's); a swap or bridge to Arbitrum is signed on its source chain as
  usual. Moving the SDK needs no change here.
- **Approval**: USDC on Arbitrum is approved to Sodax's asset manager on Arbitrum (read from Sodax's config for that chain,
  not Base's). ETH needs none. "Max" keeps 0.00005 ETH back for gas, as on Base.
- **Balances and links**: an Arbitrum card (ETH, USDC, USDT by `balanceOf`), Arbiscan links.

### The USDT bridge

USDT moves through Sodax's USDT vault between Base, Arbitrum and Sonic, every way round, one move per request (D1214).
Base's and Arbitrum's USDT are bridge-only in Journear's demo: no swap pays or receives them (`bridgeOnly` in
`src/tokens.ts`), so a USDT ⇄ USDT pair is always a bridge with no Bridge/Swap switch. Sonic's USDT still swaps.

**How it turns on, by itself.** The six USDT rows in `src/swap/routes.ts` wait for one gate, `USDT_GATE`. The page opens
it only when `usdtBridgeOpen` (`src/hana/mainnetDemo.ts`) reads all of these from the SDK at runtime:

1. **Journear lists all three USDT tokens**: Sonic's, Base's and Arbitrum's are on the SDK's token list (`knownToken`
   from `@hana-id/core`). Today all three are on Journear's list awaiting the Tech Lead, so none is there. Journear moves
   each row to its token list once the issuer's page is checked, and signs USDT only when all three have moved.
2. **The demo names Base, Arbitrum and Sonic** in `hana.mainnetDemo.evmChains` (the USDT bridge is read only under Sonic's
   switch, SDK 0.10.0 and later).
3. **The demo prices USDT**: `hana.mainnetDemo.prices.assets.USDT` (SDK 0.10.0 and later).

Until then the USDT tokens on Base and Arbitrum are never in the "You pay" or "You receive" lists, so the bridge is never
shown and then refused. When Journear ships an SDK with the three rows listed and its demo names the chains, the option
appears with no code change here. If the gate closes again while a USDT pair is picked, the form goes back to its
start. Journear's vault has the last word either way.

### What hasn't been confirmed live

The bridge was built against the packaged SDK, its types and unit tests, without calling Sodax. These can only be
confirmed on the real network, once Journear's vault can value bridges:

- Journear's vault accepting and valuing both directions. Until it can, every bridge is refused as `mainnet_demo_unknown_call`.
- That the bridge is truly 1:1: Sodax's vault has `depositFee` and `withdrawalFee` fields the SDK ignores, so a non-zero
  fee would make "exactly X" wrong.
- The live limit and how much USDC is on the Stellar side; Sodax's spoke rate limit.
- `createBridgeIntent({ raw: true })` against real chains, including the Soroban simulation for a Stellar source.
- `sodax.api.bridge.submitTx` and `getDetailedStatus` responses, their timing, and the hub-to-destination hop.
- How failures look in practice, and whether key export is enough to recover funds stuck on the hub.

### On mainnet, after Journear's launch

A real partner does the same thing with a **live key** and none of the demo's limits:

1. Journear registers a live app for you (`pk_live_…`): live keys come from the mainnet MPC, after Journear's address freeze,
   so addresses are permanent. Use `environment` for Journear's production deployment and your production origin.
2. Configure the chains you use in `createHana({ evm: { chains: [{ id: 8453, rpcUrl }] }, stellar: { networkPassphrase:
   'Public Global Stellar Network ; September 2015' } })`, with your own RPC providers (not the public endpoints).
3. Keep this page's flow: quote, allowance, `createIntent({ raw: true })` before the click, Journear's provider in the click,
   `submitTx` and status after. There is no $10 cap and no red warning; instead show Journear's normal approval window and
   your own limits, fees (Sodax partner fees) and slippage.
4. Handle Stellar's onboarding: account activation (Sodax offers sponsored activation, `sodax.sponsoring`) and
   trustlines before the first non-XLM delivery.
5. Show the Support ID and the error details as this sample does; Sodax's intent hash and transaction links help both
   support teams.

## Tokens

Each chain's gas token plus Circle's USDC and EURC (no EURC on Arbitrum; on Sonic, wS, USDT and WETH too; and USDT on Base
and Arbitrum, for the USDT bridge only): Sodax lists them all as swap tokens
(`sodax.config.getSupportedSwapTokensByChainId`), and quotes route for every pair under $10. Sodax lists more (weETH,
cbBTC, SODA, bnUSD, …); this sample keeps to the most familiar ones. `src/tokens.ts` holds them, and the swap page
compares them with the config packaged in `@sodax/sdk` (`checkAgainstSodax`) and disables any token that disagrees.

| Token | Chain | Address / issuer | Verified against |
|---|---|---|---|
| ETH | Base | native | Base's gas token; Sodax uses `0x000…000` |
| USDC | Base | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` (6 decimals) | [Circle: USDC contract addresses](https://developers.circle.com/stablecoins/usdc-contract-addresses), on-chain `symbol()`/`decimals()`, Sodax config |
| EURC | Base | `0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42` (6 decimals) | [Circle: EURC contract addresses](https://developers.circle.com/stablecoins/eurc-contract-addresses), on-chain, Sodax config |
| USDT | Base | `0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2` (6 decimals; bridge only) | Journear's token list (awaiting the Tech Lead), Sodax config |
| ETH | Arbitrum | native; Sodax uses `0x000…000` | Arbitrum's gas token |
| USDC | Arbitrum | `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` (6 decimals) | Circle's USDC list, Journear's token list and `MAINNET_DEMO`, Sodax config |
| USDT | Arbitrum | `0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9` (6 decimals; bridge only; the contract calls itself "USD₮0") | Journear's token list (awaiting the Tech Lead), Sodax config |
| XLM | Stellar | native; Sodax uses its asset contract `CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA` | Stellar's gas token; contract id computed from the native asset on pubnet |
| USDC | Stellar | issuer `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`; asset contract `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75` | Circle's USDC list, the issuer's [stellar.toml](https://www.centre.io/.well-known/stellar.toml), contract id computed from `USDC:GA5Z…` on pubnet, Sodax config |
| EURC | Stellar | issuer `GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2`; asset contract `CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV` | Circle's EURC list, [circle.com stellar.toml](https://www.circle.com/.well-known/stellar.toml), contract id computed, Sodax config |
| S | Sonic | native; Sodax uses `0x000…000` (18 decimals) | Sonic's gas token |
| wS | Sonic | `0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38` (18 decimals; priced as S) | Sodax config; on-chain `decimals()` (S6 plan 2.6) |
| USDC | Sonic | `0x29219dd400f2Bf60E5a23d13Be72B486D4038894` (6 decimals) | Circle's USDC list, Sodax config, on-chain |
| USDT | Sonic | `0x6047828dc181963ba44974801FF68e538dA5eaF9` (6 decimals) | Sodax config, on-chain. Who issues it on Sonic isn't established (S6 plan 2.6) |
| WETH | Sonic | `0x50c42dEAcD8Fc9773493ED674b675bE577f2634b` (18 decimals; priced as ETH) | Sodax config, on-chain. A bridged token, not a wrapper anyone can unwrap on Sonic |

All Stellar amounts are 7 decimals. Only the right issuer counts: anyone can issue a Stellar asset called "USDC", and
the balance reader matches the issuer exactly.

## Prices

USD values come from **Sodax's own price oracle** (`sodax.backendApi.getOracleCandles`, the latest one-minute close,
cached by Sodax for about 10 seconds and by the page for 30). They are labelled approximate everywhere: they drive the
display, the swap page's USD estimates and, when the vault sends no prices, its cap check and "Max $9" (Journear values each request
with its own prices, which the demo status shows with their source); what a swap returns is the solver's quote.

## Email sharing (step 4)

Your backend sees a user's email only if they share it with your app, on Journear's own sheet (your app's name and the
exact address). The app's **email sharing** setting has to be on in the partner portal (app page, **Login & sessions**:
"When the app asks"); until it is, the page shows `email_sharing_unavailable` with "turn it on" (`data.reason: 'off'`).

On the Identity token page, **Share my email** calls `useEmailSharing().request` directly in the click, like `login()`,
so Journear's window opens at once, and the page shows the answer: granted, declined, or dismissed (the window was closed).
On granted or declined it fetches a new token, and the claims table shows `email` and `email_verified` once shared; the
backend's "Verified" panel shows the address as well. Key users on `sub`, never on the address.

**Stopping.** The same button, labelled **Manage email sharing** once shared, opens Journear's sheet with **Stop sharing**.
It stays visible while signed in: the guide requires this of any app with an auto-approve policy, whose users may never
see Journear's approval window. After a stop, new tokens lose `email` at once; tokens already issued keep it until they
expire (at most 1 hour), and whatever your backend stored is yours to delete.

## Read-only preview

Signed out, the Balances and Sodax swap pages accept any public Base address and Stellar account ("Preview these
addresses"): balances, quotes and the built intent work for them, and nothing can be signed. Handy to try the page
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

The sign-in entry on Connect (Continue with Google, Continue with email, the optional email address, the sign-in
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
  tokens.ts             the demo tokens (addresses, issuers, sources) and the check against Sodax's config
  hana/                 config (key, environment, chains, mainnet endpoints, NEAR testnet), errors, the mainnet
                        demo state, EVM, Stellar and NEAR helpers (near.ts: reads, the guestbook, the delegate
                        action, the relayer retry, NEP-413 checking), login.ts (a stopped sign-in), sponsor.ts (the
                        gas-free check-in and its gate)
  identity/             token decoding for display, the call to the backend
  balances/             Base (viem) and Stellar (Horizon) balance readers, formatting, the balances hook and panel,
                        the read-only preview addresses, explorer links; Solana (solana.ts, PublicNode) and Sui
                        (sui.ts, Mysten's GraphQL) readers with post.ts, not wired to the page yet
  sodax/                the Sodax instance, quote / approval / intent / send / status, the bridge, trustlines,
                        oracle prices, Journear's Sodax providers, the Buffer polyfill
  swap/                 the cap, "Max" (Journear's prices), minimum and bridge-limit helpers, swap-or-bridge and the
                        network pickers, the route table (routes.ts: which routes Journear signs, and which the page
                        offers), the owner check, the post-send tracker
  pages/                one file per step
  journear/             Journear Passport's own elements (session chip, alerts, icons) and their scoped styles, journear.css
  ui/                   presentational pieces (panels, code blocks, notices, copy buttons, theme switch)
server/                 the identity token backend (Node, jose): verify.ts, app.ts, index.ts
test/                   unit tests (vitest); fixtures/: recorded Solana and Sui mainnet answers for the readers
vendor/                 the Journear SDK tarballs (vendor/next/: the preview the wallet-kit example uses)
```
