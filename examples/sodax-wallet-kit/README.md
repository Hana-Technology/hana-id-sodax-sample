# Journear Passport in Sodax's wallet kit: a worked example

Journear Passport gives people a wallet when they sign in with their email: no extension, no recovery phrase. This
example shows how Sodax's wallet kit (`@sodax/wallet-sdk-react`) can offer it as one more wallet, switched on per
partner, the way the kit already offers Privy email login as an opt-in. It is written for Sodax's developers and
decision makers: a page to watch, and a sample to read and copy from, not a package.

It is separate from the main sample app (which uses `@sodax/sdk` directly, also with React 19 since 2026-12-17): Sodax's wallet kit needs
React 19, so this folder has its own `package.json`. It uses the same Journear SDK as the main
sample, 0.10.2 from npm. That includes Journear Passport's Solana and Sui wallets for Sodax apps ("Solana devnet and Sui
testnet", below).

## What the page shows

One page, four numbered panels, so the three roles and what each one does are visible at once:

| | Panel | What it is |
|---|---|---|
| 1 | **Sodax's portal (stand-in)** | One switch per partner, "Social login (Journear Passport)", with the partner's name and its publishable key (shortened). Flipping it changes what Sodax's partner settings return for that partner. |
| 2 | **A partner's site** | A plausible partner page (Partner A or Partner B) that embeds **Sodax's swap widget (stand-in)**. The widget has a normal "Connect wallet" button and wallet picker, a **real quote from Sodax** and a **Sign to confirm** button. |
| 3 | **What just happened** | A live, timestamped log of what the page really did, in plain words, and a standing check of everything it fetched from Journear Passport ("Nothing downloaded, no requests" while the switch is off). |
| 4 | **The code** | The real files, read in at build time (`?raw`), so they can't drift: the add-on, the widget's one `<JournearPassport … />` line, what a partner does (nothing in code), and the Stellar change to Sodax's kit. |

Partner A starts with the switch on, Partner B with it off. The selector at the top ("Show the site of") loads the
other partner's site: each site is its own page, so the page reloads and the log starts again. Both partners use the
same test publishable key (the page says so in small print) unless `.env.local` sets `PARTNER_B_PUBLISHABLE_KEY`.
Each browser has its own switches ("Where the switches are kept", below).

### What is real and what is a stand-in

| Real | Stand-in (labelled on the page) |
|---|---|
| Sodax's wallet kit `@sodax/wallet-sdk-react` 2.4.0 (with the proposed Stellar change applied, below): the provider, the wallet lists, the connect flow, signing | Sodax's portal: the real one is private. Here: two routes, answered by `server/stand-in.ts` (on the dev server, or the hosted copy's Worker). |
| Sodax's public SDK `@sodax/sdk` 2.4.0 for the quote (`sodax.swaps.getQuote`) | Sodax's swap widget: the real one is private. Here: `src/widget/`, built on the real kit. |
| Journear Passport's SDK `@hana-id/web` 0.10.2 against its hosted test environment (`sandbox-dev`); on Solana and Sui, its Sodax add-on `@hana-id/sodax` | Sodax's partner configuration service (`/swaps/widget/config/{appId}`): `server/stand-in.ts` answers for it. |
| The log's events: the browser's download records (Performance API), the page's elements, the kit's lists, the wallets' answers | The partner's site: a generic page with a made-up name. |

No Sodax logo or brand asset is used; wallet names and icons are the ones the wallets give the kit.

### The kit's own parts and what this page draws

The kit (2.4.0) is headless: it ships the connect flow and the lists, not a dialog. The widget uses the kit's
`SodaxWalletProvider`, `useWalletModal` (its connect flow: network, then wallet, then connecting, success or error),
`useChainGroups` (the networks), `useXConnectorsByChain` and `sortConnectors` (each network's wallets),
`useConnectedChains`, `useXDisconnect` and `useXSignMessage`. Drawn by hand here: the dialog and buttons around them,
and everything outside the widget (portal, log, code panel).

### The quote

The widget asks Sodax for a real quote with `@sodax/sdk` (`src/widget/quote.ts`): 10 USDC on Base for XLM on Stellar.
A quote is a read: no wallet, no funds and no backend of ours. Sodax has no testnet, so the quote uses **live mainnet
prices**. A testnet quote isn't possible, and a real swap isn't attempted: the Journear test app signs only for test
networks, and a demo shouldn't move funds. So the widget stops at **Sign to confirm**: the connected wallet signs a
message that states the quote ("This signature moves no funds."). The page never shows a swap result.

## Run it

You need a Journear test app on `sandbox-dev` whose allowed web addresses include `http://localhost:5173` (the main
sample's `docs/setup.md`, "Get a publishable key"), and an email address you can read.

The main sample uses `http://localhost:5173` too (it is the address the test app allows): **run one of the two at a
time**. The dev server refuses to start on another port (`strictPort`).

```sh
cp .env.example .env.local      # then put the app's pk_test_ key in PARTNER_PUBLISHABLE_KEY
npm install                     # installs everything, the Journear SDK included, and applies patches/
npm run dev                     # http://localhost:5173 (Partner A), http://localhost:5173/?partner=b (Partner B)
npm test                        # the add-on in the real kit, with a stand-in SDK (below)
npm run typecheck
npm run build                   # then `npx vite preview` serves the build on 5173, with the same stand-ins
```

After pulling a change to `patches/`: `rm -rf node_modules/@sodax/wallet-sdk-react && npm install` (so the new patch
applies to a clean copy), then `npm run dev -- --force`. Vite keeps its own pre-built copy of the kit and doesn't
notice a change inside `node_modules` by itself. The same after the Journear SDK's version changes:
`npm install`, then `npm run dev -- --force`.

### Where the switches are kept

In your browser, not on the server. Flipping a switch changes it for you only: the stand-in for Sodax's server keeps
it in a cookie it sets in your browser (and reads back on every request, so the settings still come from "Sodax's
server"). The cookie lasts a week from your last flip. Another browser, or a private window, starts again with
Partner A on and Partner B off (or what `.env.local` says). Restarting the server changes nothing; to start again,
flip the switches back or open a private window. The same holds for the hosted copy (below): one visitor's switches
never change anyone else's. If your browser blocks cookies for the page, a flip doesn't stick and the log says so.

## Hosted copy

A copy of this page on the web, for people who can't run it on their own computer. It is one Cloudflare Worker, on the
free plan: it serves the built page and answers the stand-ins with the same code as `npm run dev`
(`server/stand-in.ts`). So it shows exactly what the local page shows, Partner B's "Nothing downloaded, no requests"
included. It stores nothing: no database, nothing to set up besides the steps below.

To put it online (you need a Cloudflare account; the first `wrangler` command opens a browser to log in):

1. Check that `.env.local` has the test app's `pk_test_` key in `PARTNER_PUBLISHABLE_KEY`, and
   `VITE_HANA_ENV=sandbox-dev`. The key goes into the Worker, which hands it out as the partner settings; only
   `VITE_HANA_ENV` is built into the page's files. Neither is committed. The build stops if a key isn't a test key
   (`pk_test_…`) or the environment isn't a test one.
2. `npm install`, then `npm run build`. The build also checks that the page loads nothing of Journear Passport's by
   itself: no SDK file, no preload of one, no connection to its web addresses, except through the add-on's on-demand
   import. It fails if it finds any ("checked: …" in its output when all is well).
3. `npx wrangler deploy`. At the end it prints the address your Worker gets (ending in `workers.dev`). On an account
   that has never used Workers, wrangler first asks you to choose the account's `workers.dev` name, and the new
   address can take a few minutes to start answering.
4. Ask Journear to add that address to the test app, exactly: `https://` and the host, with no path and no `/` at the
   end. It starts working a few minutes later.
5. Open the address, with popups allowed for it.

After a change: steps 2 and 3 again. The address stays the same.

To try the hosted version on your computer first: stop `npm run dev`, then `npm run build` and `npx wrangler dev`. It
serves the Worker on `http://localhost:5173` and needs no login.

Good to know:

- **Nothing about the account or the address is in this repository.** `wrangler.jsonc` has no account ID: wrangler
  uses the account you log in with. The Worker is called `journear-sodax-wallet-kit-demo` (change `name` there for
  another). Keep the address your Worker gets out of the repository too.
- **The free plan allows 100,000 Worker requests a day.** Only the stand-ins count: 2 per page load, and 2 or 3 per
  flip. The page's files are served by Cloudflare directly, at no cost, and keep working if that limit is reached.
- **Any other address gives "not found"** (404), as do the build's own files (`build/`, `wrangler.jsonc`, `.env.local`
  are never uploaded).
- **`npx wrangler dev` reads `.env.local`** and lists its values as hidden settings; the Worker doesn't use them (it
  uses the build's copy). `npx wrangler deploy` doesn't upload `.env.local`.
- **Search engines are asked not to list it**, and browsers not to guess file types (the same headers as the local
  servers, `server/stand-in.ts`; for the page's files, from `_headers`, which the build writes into `dist/`). No
  opener policy: it would cut the page off from Journear Passport's sign-in window. No Content Security Policy: this
  demo doesn't need one.
- **Other sites may show this page in a frame, for now** (a decision of 2026-12-02). Blocking that would only stop
  other sites from framing this page; it would not affect Journear Passport's own hidden frame or its windows.
- **Only the page itself changes the switches.** A switch request from another website, or one that doesn't say where
  it comes from, is refused.

## A two-minute demo script

Before you start: `npm run dev` (or the hosted copy), Chrome with popups allowed for the page's address, your
email inbox at hand, and the page open on **Partner B** (`http://localhost:5173/?partner=b`, or the address your Worker
gets with `/?partner=b`). If you flipped switches in an earlier run, flip them back (Partner A on, Partner B off) or
use a private window.

1. **Partner B, switch off (0:00–0:20).** Point at panel 1: "This is Sodax's portal, a stand-in. Partner B has social
   login off." Point at panel 3's green box: "Nothing downloaded from Journear Passport, no requests: a partner that
   doesn't turn it on pays nothing for it." Click **Connect wallet**, then **EVM**: no Journear Passport. Close.
2. **Partner A, switch on (0:20–0:45).** Click **Partner A** at the top (the page reloads). Read panel 3 from the top:
   "The widget read Partner A's settings: two new fields, `socialLogin` and `publishableKey`. Only then the add-on
   downloaded Journear Passport's SDK, the wallet announced itself to the kit's EVM list, its hidden frame came up,
   and it joined the Stellar list." Click **Connect wallet**, then **EVM**: "Journear Passport, next to any wallet the
   browser already has."
3. **Connect and sign (0:45–1:15).** Click **Journear Passport**; sign in with your email in the window that opens. The
   moment it closes, the button says **Connected**: "No waiting screen: the wallet follows by itself." Panel 3:
   "Signed in", then "Connected (EVM) with Journear Passport", with the address. Point at the swap box: "a live quote from Sodax".
   Click **Sign to confirm**, approve in the Journear Passport window: "Signed by Journear Passport (EVM)". Say: "It
   signs the quote; nothing moves."
4. **Switch it off and on (1:15–1:35).** In panel 1, flip **Partner A** off. Panel 3: "The connection ended, it left
   the Stellar list, the widget hides it from the EVM list, its hidden frame is gone." Flip it on again: "Back, once
   in each list, the same EVM entry as before, and connected again by itself: the user was still signed in."
5. **The code (1:35–2:00).** Panel 4, tab 1: "This is all Sodax adds to its kit, one short file, like its
   Privy add-on, and no reaching into wagmi." Click note 2 (the only place the SDK is loaded) and note 1 (what the
   kit's EVM list leaves out while the switch is off). Tab 2: "The widget writes one element." Tab 3: "A partner
   writes no code: they flip the switch; their site needs its web address registered and popups allowed." Tab 4:
   "Stellar needs a small change to Sodax's kit; EVM needs none beyond that filter."

If the sign-in window doesn't appear (a browser blocked it), the wallet shows a "Sign in with Journear Passport"
button in the page instead: one more click.

## What is here

| File | What it is |
|---|---|
| `src/journear/index.tsx` | The add-on: what the kit would ship as `@sodax/wallet-sdk-react/journear`. 133 lines, half of them comments and types; no wagmi import. |
| `src/journear/chains.ts` | The add-on's Solana and Sui part: lists the wallet in the kit's Solana and Sui lists through Journear's `@hana-id/sodax/solana` and `/sui` (on-demand imports), only where configured. |
| `src/widget/testnets.ts`, `src/widget/TestSends.tsx`, `src/widget/sends.ts` | Solana devnet and Sui testnet in the widget, off unless `.env.local` turns them on: the kit's two slots, and a plain send on each from whichever wallet is connected there. |
| `src/widget/SwapWidget.tsx` | The stand-in widget: the kit's provider (set up when the page loads), the partner's settings fetched afterwards, the quote and the signature, and the one `<JournearPassport … />` element (between `journear-usage` marker comments, which the code panel reads). |
| `src/widget/WalletPicker.tsx` | "Connect wallet" and the picker, drawn around the kit's `useWalletModal`. |
| `src/widget/shown.ts` | The widget's EVM list filter: Journear Passport's connector is left out while the switch is off (the add-on's `isJournearPassportConnector`). |
| `src/widget/quote.ts` | The quote from Sodax (`@sodax/sdk`), and the message the wallet signs. |
| `src/demo/` | The demo page: the portal stand-in, the log and what feeds it (`observers.tsx`), the code panel and its small highlighter. |
| `vite.config.ts` | The dev server, with the stand-ins (below). It also reads Journear Passport's web addresses from the SDK's environment list at build time, so the page can check it made no request to them without loading the SDK. `npm run build` also writes the partners as they start, keys included, to `build/partner-defaults.json` for the Worker (not committed). |
| `server/stand-in.ts` | The stand-ins, shared by the local servers and the hosted copy: the configuration service (`GET /swaps/widget/config/{appId}`, two partners), the portal's two routes (`GET /__demo/partners`, `POST /__demo/switch?appId=…&on=true\|false`), the switches cookie and the headers. `server/node.ts` plugs it into the dev server. |
| `server/worker.ts`, `server/index.ts`, `wrangler.jsonc` | The hosted copy: one Cloudflare Worker that answers the stand-ins, with `dist/` as its static assets ("Hosted copy", above). |
| `server/build-check.ts` | What `npm run build` checks: test keys and a test environment before building, and afterwards that the page loads nothing of Journear Passport's by itself. |
| `test/` | The add-on in the real kit with a stand-in SDK (`npm test`). |
| `patches/` | The proposed Stellar change for Sodax's kit, applied to the published 2.4.0 packages (below). |

## How it works, in four steps

1. **The widget starts as today.** Its wallet provider (`SodaxWalletProvider`) is set up when the page loads, before
   anything is known about the partner.
2. **The partner's settings arrive.** The widget already fetches each partner's settings (fee, fee receiver). Two more
   fields go there: `socialLogin` (the partner's switch) and `publishableKey` (the partner's Journear Passport key).
3. **Only if the switch is on**, the add-on loads Journear Passport's SDK (a dynamic `import()`), creates the wallet
   with the partner's key and adds it to the Stellar wallet list. On EVM nothing more is needed: the wallet announces
   itself (EIP-6963) and the kit's wagmi lists it.
4. **When the switch turns off** (or the component unmounts), a connection to it ends, it leaves the Stellar list, and
   its hidden frame is removed. wagmi keeps its one EVM connector, which refuses until the wallet is on again, so the
   kit leaves it out of the EVM list it shows (below). Turning it on again lists it once, however many times it is
   flipped, through the same connector.

```tsx
// inside <SodaxWalletProvider>, once:
<JournearPassport
  setting={partnerConfig?.journear}          // { socialLogin, publishableKey }, undefined while loading
  environment="sandbox-dev"                  // Journear Passport's test environment
  evmChains={[{ id: 84532, rpcUrl: 'https://sepolia.base.org' }]}
  stellarNetworkPassphrase={Networks.TESTNET}
  onError={reportToYourLogs}
  onConnectionLost={showToTheUser}           // Journear Passport's own sentence ("Signing out", below)
/>
```

The wallet's Stellar id in the kit is `journear-passport` (`JOURNEAR_PASSPORT_MODULE_ID` from
`@hana-id/web/stellar-wallets-kit`). The kit's "Hana" calls (`useBatchConnect(['hana'])`, `useIsWalletInstalled`)
look for Hana Wallet, a different product, by any id containing "hana"; Journear Passport's default id, `hana-id`,
would be caught by them.

## Connected as soon as the window closes

After the user has signed in, Journear Passport's window closes and the wallet follows a few seconds later. The kit's
own connection exists only then, so on its own the kit would keep its "waiting" dialog up. The widget doesn't make the
user wait at it. With `useJournearSignIn()` from the add-on it:

- shows **Connected** at once, with the wallet's icon and nothing that looks like loading;
- lets the user press **Sign to confirm** at once. `prepareJournearApproval()` opens Journear Passport's window in that
  click ("Almost ready…"), and the signature follows by itself once the kit is connected;
- hides the kit's dialog (`state.kind === 'connecting'`); the kit goes on connecting behind it, and an error still
  opens the dialog;
- shows a returning user's short addresses in the menu, where Journear has switched early addresses on for the app.
  They aren't confirmed yet, so they are dimmed and can't be copied or selected;
- ends the sign-in when the user presses **Disconnect** meanwhile (`signOutOfJournear()`): the kit has nothing to
  disconnect yet.

## The EVM list while the switch is off

Journear Passport's SDK (0.5.2 on; 0.10.2 here) keeps one EIP-6963 announcement per page,
`hana.eip6963`, whose provider follows the wallet however often it is turned off and on: wagmi lists it once, through
one connector, and the add-on needs no access to wagmi at all. While the wallet is off, wagmi keeps that connector and
connecting through it fails with "Journear Passport is turned off on this page.". A partner that has the switch off
must not see the wallet, so the kit leaves that connector out of the EVM list it shows while the switch is off:

```ts
const shown = switchOn ? evmWallets : evmWallets.filter(c => !isJournearPassportConnector(c));
```

`isJournearPassportConnector` (from the add-on) matches the connector's id, the SDK's EIP-6963 `rdns`, once the wallet
has been on in the page; with the switch off since the page loaded there is no such connector to hide. In Sodax's kit
this filter belongs where it renders its EVM wallet list; here it is the widget's (`src/widget/shown.ts`).

When the wallet comes back with the user still signed in, wagmi connects again by itself, as it does for an unlocked
browser extension; the page's log says "Connected again by itself". If the user had pressed Disconnect, they are signed
out ("Signing out", below), and Sodax's kit also keeps that choice (its own "user disconnected" flag) and doesn't show
the wallet as connected; connecting again is the user's click, and a new sign-in. The tests check both.

The add-on needs no queue between starts and stops: turning off happens at once when the switch flips (the Stellar
module is removed and the client destroyed before anything else can start), and a start checks it is still wanted
after each wait, so React StrictMode's double mount and quick flips leave one wallet and nothing behind.

## What to copy

- `src/journear/index.tsx` as `src/journear/index.tsx` in `@sodax/wallet-sdk-react`, with a `./journear` entry in
  `package.json` and the build config, like `./privy`, and Journear Passport's SDK (`@hana-id/web`) as an optional peer
  dependency. Nothing outside that entry imports it.
- The EVM list filter (above) where the kit draws its EVM wallet list, fed by the partner's switch.

## The Stellar change this needs

Sodax's kit (2.3.0 and 2.4.0) builds its Stellar Wallets Kit once, with its built-in wallets only, and looks for Stellar wallets
only when it mounts. The proposed change (not in a Sodax release yet) is three small things:

1. **Extra Stellar wallets.** `config.STELLAR.modules` adds Stellar Wallets Kit modules at start, and
   `addStellarWalletModules` / `removeStellarWalletModules` from `@sodax/wallet-sdk-react/xchains/stellar` add or remove
   one after mount. `removeStellarWalletModules(ids)` also forgets a stored Stellar connection to any of `ids`, even
   when that wallet was never registered on this page load (below, "A connection remembered from an earlier visit").
2. **The wallet's own error.** When a Stellar signature fails, the wallet's error is kept as `cause` (until now only
   "Failed to sign transaction").
3. **Disconnect tells the wallet.** On Stellar, the kit's Disconnect now calls the wallet's own `disconnect()` when it
   has one, and waits at most one second for it. Until now it called nothing, so the wallet never heard of it. None of
   the kit's built-in Stellar wallets has a `disconnect()`, so nothing changes for them; the Stellar Wallets Kit's
   Ledger, Trezor and WalletConnect modules, if a partner adds them, do have one and are now called too ("Signing
   out", below).

The source change is on the branch `feat/stellar-wallet-modules` of `Hana-Technology/sodax-sdks` (a fork of Sodax's
repository), all three parts. Here, `patches/` applies the same change to the published 2.4.0 build output with
`patch-package` on every `npm install`; the install stops with an error if a patch doesn't apply exactly or was made
for another version of the kit. Once Sodax publishes the change, drop `patches/` and `patch-package` and move to that
release.

Not in the change: a way for a Stellar wallet to tell the kit that the user signed out (neither the Stellar Wallets
Kit 1.9 nor 2.x has one). For Journear Passport the add-on does it itself ("Signing out", below), with the change's own
calls. For other Stellar wallets a small change can't do it in general. We propose these options to Sodax's team:
disconnect every chain of a wallet together (what this widget does), clear the Stellar connection when a signature
fails because the user is signed out, or ask the Stellar Wallets Kit's authors for such a signal.

**A note for Sodax's team: the kit's storage and several tabs.** The kit keeps its connections in one entry of the
browser's storage (`xwagmi-store`), which every tab of a site shares. Each tab writes the whole entry again on every
change of its own state, and never reads what other tabs wrote. So a tab that is behind (it still shows a connection
another tab ended) writes that connection back, and the next page load of any tab shows it again. This is true for
every wallet in the kit, MetaMask included, not only Journear Passport. Our suggestion: have each tab read the entry
again when another tab changes it (the browser's `storage` event, and the store's own `rehydrate()`).

## Dependency warnings

Almost everything GitHub's dependency warnings list for this folder comes in through Sodax's wallet kit and SDK, not
through code this example chose. `package.json` raises the ones that have a fixed release the packages using them can
take, with `overrides` (checked 2026-12-03; `npm ci`, the patches, the tests and the type check pass with them). Each
stays in the major version its users ask for, except two, checked by hand: `toml` 3 → 5 (`parse()` works the same; the
new one refuses integers too large for JavaScript) and axios 0.21.4 → 0.35.0 (0.x releases may break; its only user,
`@json-rpc-tools/provider`, connected to and called a local JSON-RPC server with it, as it does with 0.21.4).

| Override | Why |
| --- | --- |
| `axios@^1.0.0` → 1.21.1 | proxy, redirect and prototype-pollution advisories (most only affect Node) |
| `axios@<1.0.0` → 0.35.0 | the same advisories, for the Injective wallet's old JSON-RPC helper; that code is not in the built page |
| `bn.js@^5.0.0` → 5.2.5 | an infinite loop |
| `@metamask/sdk@0.32.0` → 0.33.1 | the advisory about the bad `debug` 4.4.2 of 2025-09-08 (the lockfile has 4.4.3, and 0.33.1 pins 4.3.4, so no bad copy was ever here). It comes in through `wagmi` 2.16.9, which Sodax's wallet kit pins and whose connectors pin 0.32.0; `@wagmi/connectors` 5.11.2 moved to 0.33.1 itself. Not in the built page (the kit uses no MetaMask connector). Checked 2026-12-21 |
| `jayson@^4.0.0` → 5.0.0 | `stream-json` 1.9.1 (prototype pollution and slow parsing; Node only, in jayson's server and stream helpers, not in the built page). jayson 5 drops `stream-json`, `uuid` and `eyes`; its browser client, the one part `@solana/web3.js` uses, is the same apart from how it makes request ids. A new major version, checked by hand 2026-12-21 |
| `cross-spawn@^7.0.0` → 7.1.2 | command injection on Windows (install-time only: `patch-package`, React Native's tools); 7.1.2, not 7.1.0, because it closes gaps in 7.1.0's Windows escaping |
| `protobufjs@^7.0.0` → 7.6.6 | code injection and denial of service (the Trezor packages; not in the built page) |
| `semver@7.7.1` → 7.8.6 | a slow range parse, in the 7.7.1 that `@stellar/freighter-api` 5.0.0 pins; declared but not loaded: freighter-api 5.0.0's runtime bundle never imports it |
| `toml` → 5.0.1 | prototype pollution and denial of service; a new major version (above), and nothing here parses TOML |
| `valibot@<1.2.0` → 1.5.0 | a slow emoji check, in the 1.1.0 that `sats-connect` and `@sats-connect/core` pin; this code ships in the page. Sodax's own 1.4.2 (`@sodax/sdk`, `@sodax/bridge-api`, `@sodax/swaps-api`) is not affected and stays |
| `ws@^7.0.0` → 7.5.14, `ws@^8.0.0` → 8.23.0 | memory exhaustion (Node only: browsers use their own WebSocket) |

`happy-dom` (tests), `patch-package` (whose `tmp` had a path traversal) and `vite` (7.3.8: the dev server, when opened to the network with `--host`, ran code a request sent it) were raised directly.

Code that ships in the page and changes with these overrides, so re-test what uses it (Bitcoin wallets through
`sats-connect`, and PancakeSwap amounts in Sodax's SDK):

- `valibot` 1.1.0 → 1.5.0 and `axios` 1.12.0 → 1.21.1 for `sats-connect` and `@sats-connect/core`
- `bn.js` 5.2.1 → 5.2.5 for `@pancakeswap/swap-sdk-core`
- in the root sample: `axios` 1.21.0 → 1.21.1 (the Injective and Cosmos libraries) and `bn.js` 5.2.1 → 5.2.5 for
  `@pancakeswap/swap-sdk-core`

These need a change upstream, as no fixed release fits here (checked 2026-12-21):

- `bigint-buffer` 1.1.5 (high; no fixed release at all), through `@solana/web3.js` and `@solana/spl-token` in Sodax's
  SDK and wallet kit. The advisory is about the native code's `toBigIntLE()`; in the browser the package's `browser`
  field swaps in its plain-JavaScript fallback, so the page never has that code. Removed when Solana's
  libraries in Sodax's packages drop it.
- `decode-uri-component` 0.2.2 (high and medium: the fixes are 0.5.0 and 0.5.1), through Stellar's wallet kit →
  WalletConnect 2.11.2 → `query-string` 7.1.3. It ships in the page, but only decodes WalletConnect's own pairing
  links, and the worst case is a slow tab for the user who opened it. The fixed releases are ESM-only and
  `query-string` 7 loads it with `require` (8 still asks for 0.2), so an override would break it; a newer
  WalletConnect in `@creit.tech/stellar-wallets-kit` is the fix.
- `elliptic` 6.6.1 (low; every release affected: a faulty signature when the nonce has leading zeros), through Sodax's
  ICON, Injective (CosmJS), Bitcoin (`bip322-js`, `secp256k1`) and Stellar-kit wallet libraries. Journear Passport's
  wallet signs with `@noble/curves`, never `elliptic`, and this example signs nothing with a raw private key; only
  those chains' own wallets would. Removed when those libraries move to `@noble/curves`.
- `uuid` 8.3.2 and 9.0.1 (medium; fixed in 11.1.1, two major versions up), through `icon-sdk-js` and MetaMask's
  libraries (`@metamask/utils`, the MetaMask SDK). The bug is in `v3`/`v5`/`v6` when the caller passes a buffer; these
  callers use only `v4()` with no buffer, so it is not reachable. The 14.0.3 that `rpc-websockets` uses is not affected.
- `zod` 3.22.4 and 3.25.76 (high; the fix is 4.6.6, a new major version, and every 3.x is affected): forcing zod 4 on
  their users would break them. `@reown/appkit-wallet` pins 3.22.4, which is not in the built page; 3.25.76 (from
  `@ton/ton` and `abitype`) ships in the page, where `@ton/ton`'s HTTP client checks TON server replies with it. The
  bug needs a huge array sent to a schema with no length limit, so the worst case is a slow tab, and only if a TON
  server sent it. Needs its users to move to zod 4 upstream.

Also: the Stellar SDK's browser build carries its own copy of axios 1.15.0 and toml 3.0.0 inside its file, so the
overrides change the lockfile but not that copy; Stellar SDK 16 or later (axios 1.20.0, no toml) is the fix.

## What Journear Passport's SDK needs from the page

- **A registered web address.** The publishable key works only on the web addresses registered for the partner's app.
  Inside an iframe, every page around the widget must be registered too ("Inside an iframe", below).
- **Popups.** Sign-in and every approval open a small Journear Passport window from the user's click. Don't sandbox
  the widget's iframe without `allow-popups`. When a browser blocks the window (Safari does after a library's own
  waits), the wallet shows a "Sign in with Journear Passport" or review button in the page instead: one more click.
- **A hidden frame.** The wallet keeps its keys in a hidden iframe on Journear Passport's own web address. A
  `frame-src` Content Security Policy on the widget must allow it.
- **Nothing on the server for the page.** No cookies, no proxy, no callback URL to host.

## What stays on Sodax's server

- **The platform key never ships to a browser.** It is the key Sodax's backend uses to create partners' apps and
  register their web addresses with Journear Passport. Keep it in your key store, and use it only from your backend.
- **The publishable key is public.** It goes to the browser in the partner's settings. It identifies the partner's app
  and works only from the app's registered web addresses, so a copied key is useless elsewhere.
- **The switch.** Turning a partner off in Sodax's portal also suspends the partner's app on Journear Passport's side
  (through the platform API): that stops its sign-ins at once, even on pages that still have old settings cached. The
  stand-in portal here only changes the setting.

## A connection remembered from an earlier visit

Sodax's kit remembers the user's connections in the browser (and wagmi remembers its own), so a returning user is
connected again on the next visit. If the partner's switch has been turned off since, Journear Passport isn't loaded
on that visit, and a remembered connection to it could only fail: nothing could sign for it. So once the partner's
settings have arrived with the switch off, the add-on forgets a remembered Stellar connection to Journear Passport
(with `removeStellarWalletModules`, without loading anything of Journear Passport's SDK and without any request to
it) and tells the widget through the optional `onRememberedConnectionEnded` prop; this page logs "Social login is off
for this partner: a remembered Journear Passport connection was cleared". While the settings are still loading
(`setting` is `undefined`) nothing changes, and a connection to another wallet is never touched. EVM needs nothing
extra: wagmi finds no connector for a remembered Journear Passport connection, drops it, and the kit then clears its
own. If the switch is turned on again later, the user connects again with one click (they are still signed in).

Different partners' sites keep separate browser storage, so this matters for one partner whose switch was turned
off after its users connected. On this demo both partners share one web address (`localhost:5173`, or the hosted
copy's), which is how the case shows: connect on Partner A, then open Partner B.

## Signing out

Journear Passport has one sign-in for all its chains, so signing out on one chain ends it on the others too. With
Journear Passport's SDK 0.10.2 (the sign-out came in 0.5.1) and Sodax's kit with the patches, **Disconnect signs the user
out, on EVM and on Stellar**:

- **Disconnect on EVM signs the user out.** The kit asks the wallet to give up its access (through wagmi, as for any
  browser wallet), and Journear Passport answers by signing the user out. This needs no change to Sodax's kit.
- **Disconnect on Stellar signs the user out.** The kit calls the wallet's own sign-out (the third part of the Stellar
  change, above; Sodax's kit 2.4.0 as published calls nothing here). The wallet then tells the kit's EVM side that the
  user has gone (as a browser wallet does when it locks), so EVM shows as disconnected too.
- **The next Connect asks the user to sign in again.** The Journear Passport sign-in window opens: the user can
  sign in as before or as someone else. A Connect pressed while a sign-out is still
  finishing waits for it (at most 5 seconds); the browser then no longer lets the sign-in window open from that click,
  so Journear Passport shows its "Sign in with Journear Passport" button in the page instead.
- **A second Connect while a sign-in runs joins it** (SDK 0.7.0), on either chain: no second sign-in, and both
  Connects end connected when the one sign-in finishes. With 0.5.2 the second Connect cancelled the first. Once the
  Journear Passport window has closed itself and the wallet loads, Journear's card says "Almost ready…" at a second
  Connect; otherwise the page shows nothing from Journear Passport while the wallet loads.
- The sign-out covers this partner's site in every tab of the browser, not other sites: the other tabs show nothing
  connected, on every chain, as soon as Journear Passport tells them (normally within a second).
- **A reload after a sign-out stays signed out**, in the tab that signed out and in the others, with no sign-in window
  and no button: only the user's click starts a sign-in. It doesn't show "Connected" first either, after a sign-out
  the site heard of (below). Since SDK 0.7.0 this holds even for a reload in the moment after Disconnect: the SDK
  marks the sign-out in the page's own storage (`hana.signed-out.…`) before it tells Journear Passport, and a page
  that starts and finds the mark finishes the sign-out first and starts signed out. The same mark is left by a
  Disconnect on a page that had lost its link to Journear Passport (the sign-out couldn't reach it then), so that
  page's reload signs the user out instead of reconnecting them (below).
- **Disconnect ends both chains together**, EVM and Stellar, whichever chain it was pressed on: decided by the Tech
  Lead on 2026-12-03, since the user has one sign-in for both.
- **Another account.** If the user signs in with another account (in another tab of the site), the kit's Stellar
  connection to the old account ends; EVM moves to the new account by itself, as with a browser wallet.

**How the kit's Stellar side hears of a sign-out.** The Stellar Wallets Kit gives a wallet no way to say the user has
signed out, so without help the kit would go on showing a Stellar connection to Journear Passport after a sign-out
that didn't start from its own Stellar Disconnect: a Disconnect on EVM only, a sign-out in another tab of the site, the
end of the session. Worse, the kit keeps its connections in the browser's storage, which every tab of the site
shares, and each tab writes its own copy there on every change: a tab still showing the connection writes it back, and
the next page load of any tab reconnects it by asking the wallet for its address, which for a signed-out user is a
sign-in no click started (the sign-in window if the browser lets it open, else the in-page button). So the add-on ends
the kit's Stellar connection to Journear Passport itself, whenever the wallet says the user is signed out
(`hana.on('accountsChanged')` with `null`, unless the page only lost its link to Journear Passport: below), or now has
another account; and on a page load where the user turns out to be signed out it forgets a remembered one before the
kit can reconnect it (`hana.addresses`, known once the wallet is ready). It uses the Stellar change's own calls:
`removeStellarWalletModules` forgets a connection to the wallet, and `addStellarWalletModules` puts it straight back in
the list, without asking the wallet to sign out again.

**No "Connected" for a moment on a signed-out page load.** Whether the user is signed in is only known once Journear
Passport's SDK has loaded, a moment after the page. Until then the kit would show the Stellar connection it remembers.
So the add-on keeps a small note in the site's storage when the wallet says the user signed out (any tab), and removes
it at the next sign-in. Only a real sign-out writes it: the user's Disconnect, a sign-out in another tab, the end of the
session (not a lost link: below). The note is one for the whole web address, not one per app: it is read before the
page knows which app it belongs to. When the add-on loads and finds the note, it forgets a remembered Stellar
connection to Journear Passport at once, before anything is drawn. A signed-in user has no note, and the kit
reconnects them without a click, as before.

**When a page loses its link to Journear Passport.** Journear Passport works through a small hidden frame in the
page. If that frame stops working after the wallet started (something on the page removed it, or it failed), the
wallet can't do anything more on that page until it is reloaded, but the user is still signed in: this isn't a
sign-out. So the add-on writes no note and leaves the kit's Stellar connection as it is.

- **The user is told at once.** The add-on calls its optional `onConnectionLost` prop once, with Journear Passport's
  own sentence for it: "The connection to Journear Passport was lost. Reload the page and try again." This page shows
  it under the widget, and shows it again if the user tries to sign with Journear Passport on that page (the error
  from the signature itself only says "The Journear Passport vault is disconnected").
- **Until the reload**, EVM shows as disconnected (the wallet tells wagmi, as a browser wallet does) and Stellar still
  shows as connected, but a Stellar signature fails.
- **The reload connects the user again by itself, on both chains, with no sign-in.** Stellar, because the kit still
  remembers the connection; EVM, because wagmi only forgets a connection for good after the user's own Disconnect, not
  after the wallet said it went away. The tests check both.
- **How the add-on tells it from a sign-out.** Journear Passport's SDK says "no addresses" (`accountsChanged` with
  `null`) in both cases. Only its status tells them apart: `hana.status` is `'error'` after a lost link and
  `'logged_out'` after a sign-out, set right after "no addresses". The add-on checks for `'logged_out'`.
  `test/fake-matches-sdk.test.ts` checks this order on the SDK's real client (0.7.0, as in 0.5.2).
- If the user signs out in another tab meanwhile, that tab writes the note, so the next page load still stays signed
  out.

If the link fails while the page is still loading (the wallet can't start), the add-on calls `onError` instead, takes
the wallet out of the lists, and forgets a Stellar connection the kit remembered: the user connects again with a click
next time (no sign-in window if they are still signed in). That is on purpose. The Stellar change has no way to take a
wallet out of the list and keep a connection to it, and a wallet that can't start usually can't start the next time
either (the page's address isn't registered, a Content Security Policy blocks it), so a kept connection would only show
"Connected" for a wallet that can't sign. It can't bring back the two-tab problem: a forgotten connection isn't
reconnected, and nothing is written back.

Known limit: when the session ended while no page of the site was open (it timed out, or the user signed out on
Passport Home), no note was written, so the page shows "Connected" for that moment, until the SDK has loaded; then the
connection ends, with no sign-in started, and the note is there for the next load.

**The hosted side matters too.** The sign-out itself is done by Journear Passport's hosted side, not by the page. Once
that side is updated (on the hosted test environment, `sandbox-dev`, from 2026-12-03), it ends the sign-out on the
device at once and tells Journear Passport's servers right after. Before that update, a sign-out also waits for the
servers: it takes a moment longer, and a page reloaded or closed in that moment can leave the user signed in, so the
next Connect comes straight back with the same account. What the hosted copy of this page shows depends on both: the
version of this folder it was built from, and the version of Journear Passport's hosted side.

Turning the switch off doesn't sign anyone out: as after closing the tab, the user stays signed in on that device for
that partner. Suspending the partner's app on Journear Passport's side ends its sign-ins. A user can also sign out on
Passport Home.

## Solana devnet and Sui testnet

Journear Passport can also be a Solana and a Sui wallet in Sodax's kit. The kit fills its Solana list
(`@solana/wallet-adapter-react`) and its Sui list (`@mysten/dapp-kit-react`) from the Wallet Standard, so the kit needs
no change for them: Journear's Sodax add-on registers the wallet with the page (`registerSodaxSolanaWallet`,
`registerSodaxSuiWallet`, from `@hana-id/sodax/solana` and `/sui`), and the add-on here does that once the wallet has
started (`src/journear/chains.ts`). The widget then has a plain send on each chain, built as any app builds one
(`src/widget/sends.ts`): the kit's Solana wallet adapter signs and sends it, and on Sui dapp-kit signs it and the
widget executes it through the kit's own Sui client.

What Journear Passport does there (its add-on's README, "Solana and Sui"):

- **Test networks only.** Journear signs Solana devnet and Sui testnet. Sodax itself runs on mainnet, so the widget
  points the kit's two slots at the test networks (`src/widget/testnets.ts`): Solana through the kit's one Solana RPC
  setting (`SOLANA.chains[ChainKeys.SOLANA_MAINNET].rpcUrl`, a devnet URL), Sui with `SUI: { network: 'testnet' }`.
- **Plain sends and token sends only.** A SOL or SUI send to another address (a send to your own address is refused),
  or a token send. Everything else is refused before Journear's window opens (or the window closes at once), every
  Sodax swap, deposit or message on these chains among them. Messages ("Sign to confirm") are signed as on the other
  chains.
- **Off in every environment for now.** Journear tells you when Solana or Sui is on for yours. Until then this
  example keeps them off, so the widget is the EVM and Stellar one above, with no Solana or Sui slot in the kit.

### Turning them on

In `.env.local`, once Journear has told you the chain is on for the environment in `VITE_HANA_ENV`:

```sh
VITE_JOURNEAR_SOLANA=on        # Solana devnet
VITE_JOURNEAR_SUI=on           # Sui testnet
# optional, your own nodes:
VITE_SOLANA_DEVNET_RPC=        # its URL must contain "devnet": the wallet adapter reads the network from it
VITE_SUI_TESTNET_GRPC=         # a Sui testnet gRPC-Web node (default https://fullnode.testnet.sui.io:443)
```

Then `npm run dev -- --force`. With either on, the picker's networks gain **Solana** and/or **Sui**, and the widget
shows a send box for each under the quote. With Sui on, the kit's dapp-kit also fetches the Slush wallet's details
from Mysten as it starts (its own behaviour, not Journear's).

### Trying it end to end (a person, once an environment has the chains on)

You need what "Run it" needs (the test app's key in `.env.local`, an email address you can read), the two lines above, and a
second address on each chain to send to (any devnet or testnet wallet you control, or a friend's).

1. `npm install`, then `npm run dev -- --force`, and open `http://localhost:5173` (Partner A, switch on). Panel 3
   says Journear Passport's SDK was downloaded.
2. **Connect wallet → Solana → Journear Passport.** Sign in with your email in Journear's window. The
   chip says Connected; its menu shows a Solana address.
3. Copy that address and get devnet SOL for it from a faucet (`https://faucet.solana.com`, devnet).
4. In **Send 0.001 SOL on Solana devnet to**, paste the other address and press **Send on Solana devnet**. Journear's
   approval window shows the send: approve it. The widget shows the signature and a **View it** link (Solana
   Explorer, devnet), where the transfer shows as confirmed.
5. Optional: put your own Solana address as the recipient and press Send: it is refused ("This Solana transaction
   sends SOL to your own address"), and nothing is sent.
6. **Connect another chain → Sui → Journear Passport.** No second sign-in: the chip's menu adds a Sui address.
7. Get testnet SUI for it (`https://faucet.sui.io`, testnet).
8. In **Send 0.001 SUI on Sui testnet to**, paste the other Sui address and press **Send on Sui testnet**, approve in
   Journear's window, and follow **View it** (Suiscan, testnet).
9. **Sign to confirm** with Solana or Sui as the first connected chain signs the quote's message, as on EVM and
   Stellar.
10. In panel 1 flip Partner A's switch off: Journear Passport leaves the Solana and Sui lists, and refuses anything
    still asked of it there. (How the kit shows a connection to a wallet that left its list wasn't checked: note what
    the chip says.)

What to note for Journear: the time from each click to the window, whether each window says what moves in plain
words, and anything that didn't match these steps.

## Cost when the switch is off

Measured on this example's production build (`npm run build`, Vite, minified), 2026-12-02 (SDK 0.5.1):

| | Minified | Gzipped |
|---|---|---|
| The page's main chunk (Sodax's kit, React, the widget and the demo page) | 8.07 MB | 2.13 MB |
| Journear Passport's SDK, loaded only when the switch is on (3 chunks, `journear-passport-sdk-*.js`) | 103.7 kB | 33.6 kB |

With the switch off, none of Journear Passport's SDK is downloaded (only the add-on's own few lines are in the main
chunk) and no request goes to Journear Passport: the page's panel 3 shows it, from the browser's own download
records. The build names the SDK's chunks `journear-passport-sdk-*` (`vite.config.ts`); only the names change, not how
the code is split. In development the SDK is served as its own files (not minified, about 930 kB), so the page can
list them.

## Tests

`npm test` (vitest, happy-dom) renders the add-on inside the real `SodaxWalletProvider` (kit 2.4.0 with the Stellar
patch, real wagmi and its EIP-6963 store) with Journear Passport's SDK replaced by `test/fake-hana.ts` (through an
alias in `vitest.config.ts`). The stand-in behaves like the SDK where the kit can tell: a hidden frame, `ready`, one
EIP-6963 entry per page whose provider follows the newest live client and refuses with 4900 while none is on, and a
`destroy()` that ends the client's connection, a `logout()` (what the Stellar module's `disconnect()` calls) after
which the client's EVM provider says the account is gone, and, as SDK 0.5.1 does, an EVM provider that answers wagmi's
`wallet_revokePermissions` with that same `logout()` (and `null`; malformed requests -32602) and makes account requests
wait for a sign-out still running. A sign-in stands for the sign-in window (the test says
which of two accounts the user signs in with), or, after such a wait, for Journear Passport's in-page sign-in button (the
window can no longer open from the click); a Stellar signature while signed out fails with "Not logged in", as the SDK
does. As SDK 0.7.0, a sign-in has two steps (the window, then the wallet loading, `walletLoading`) that a test can
hold (`signInPace`), a second Connect while one runs joins it, and `logout()` leaves the page-side sign-out mark until
the device is signed out (a client that finds one finishes the sign-out first and starts signed out).
`test/fake-matches-sdk.test.ts` sends the same requests to the stand-in and to the installed SDK's own EVM
provider (with a small stand-in for its client) and checks they get the same answers and sign out
the same number of times, so the stand-in can't drift from the real SDK. `test/journear-cycle.test.tsx` checks:

- off and on three times: one Journear Passport connector in wagmi and one entry in its EIP-6963 store throughout,
  the Stellar list has it once while on and not while off, the widget's filter hides the EVM connector while off,
  one live client and one hidden frame while on, none while off; with and without React StrictMode;
- a connection ends when the switch turns off and comes back by itself when it is on again (the user is still signed
  in), three times;
- after the user pressed Disconnect, the wallet coming back doesn't show as connected; their next click connects,
  through a new sign-in;
- Disconnect on Stellar reaches the wallet (its Stellar module's `disconnect()`, which signs the user out) once;
  connected on both chains, it ends the EVM connection too; when the wallet's sign-out fails, the kit still ends the
  connection, with one warning; a sign-out slower than the kit's one second: the kit ends the connection at one second
  and the sign-out still finishes; the widget's Disconnect (every chain at once) leaves nothing connected and the user
  signed out;
- Disconnect on EVM only signs the user out and the next Connect goes through sign-in; connected on both chains, it
  ends the session and the kit's Stellar connection too (no second sign-out, no sign-in, the wallet still listed for
  the next Connect); after it, the next Connect can pick another account (a new EVM and Stellar address); a Connect
  pressed while the sign-out is still running waits for it, then asks for a new sign-in through the in-page button;
- a second Connect while a sign-in runs (SDK 0.7.0), on EVM, on Stellar, and on Stellar while the EVM sign-in runs:
  both reach the wallet, one sign-in, both end connected;
- the stand-in answers `wallet_revokePermissions` as SDK 0.5.1 does (`null`, one sign-out for two calls at once,
  nothing for other permission names, -32602 for malformed requests);
- while off, connecting through the kept connector fails with "Journear Passport is turned off on this page.";
- quick flips (back on before anything finished) leave one wallet and nothing behind;
- another wallet announcing itself while the switch is off adds no second entry;
- with the switch off from the start, nothing of the SDK runs;
- a wallet that can't start reports it once and leaves the lists;
- unmounting removes the wallet, its frame and its listeners.

`test/two-tabs.test.tsx` opens two tabs of the site (each its own copy of the kit, wagmi's config, the add-on and the
stand-in, over one browser storage; the stand-in's sign-out reaches the other tab, as the real one's does) and checks:
Disconnect in one tab ends the other tab's connections on every chain, with the wallet still in its lists and no
sign-in started; a reload of the tab that signed out, after the other tab has written its copy of the kit's state,
stays signed out with nothing connected, no Stellar connection stored and no sign-in started by the page load; a page
load with a stored Stellar connection to Journear Passport while the user is signed out forgets it and starts no
sign-in (Connect is then a click and a sign-in), and, after a sign-out the site heard of, never shows "Connected" even
for a moment; with no sign-out heard (the session ended while the site was closed) it still forgets it once the SDK has
loaded; signed in, it reconnects by itself as before. It also checks that a wallet that fails after it started, with
the kit holding a Stellar connection to it, leaves nothing behind in the kit's Stellar wallets, and that a sign-in with
another account in another tab ends the kit's Stellar connection to the old one. The add-on's signed-out note: a
sign-out writes it and the next sign-in removes it; a tab that loses its link to Journear Passport (the stand-in's
`loseLink()`, which says "no addresses" and then the status `'error'`, in the SDK's order) writes none, tells the page
once with Journear Passport's sentence (and the widget says it again when a Stellar signature then fails), and its
reload reconnects both chains with no sign-in; if another tab signs out meanwhile, the next load of the tab that lost
its link still stays signed out and never shows "Connected".

`test/fake-matches-sdk.test.ts` also drives the installed SDK's real client (a stand-in for its vault frame and port)
through a lost link (the frame replaced), this page's `logout()`, a sign-out the vault reports, another tab's logout
as a `disconnect` with no reason, an expired session and `destroy()`, and checks what the add-on relies on: "no
addresses" comes first, while the status is still `'logged_in'`, then the status `'error'` (with the plain sentence)
or `'logged_out'`, in the same call; `destroy()` changes no status. The stand-in does the same. For 0.7.0 it also
compares the two on: a repeat `login()` and an `eth_requestAccounts` while a sign-in runs (one window, the same
addresses, and the same events in the same order: `logging_in`, `walletLoading` true, the addresses, `logged_in`,
`walletLoading` false); `cancelLogin()` ending every call that joined; `walletReady()`; and the sign-out mark (left by
a page that goes before its sign-out finished, or by a sign-out on a page that lost its link; the next client signs out
before anything else and shows only `logged_out`; removed by a sign-out that finishes).

`test/stand-in.test.ts`, `test/hosted.test.ts` and `test/hosted-partner-b.test.tsx` check the stand-ins and the hosted
copy: Partner A on and Partner B off to start; a flip changes the settings for that browser only (two visitors, and a
new one); a cookie the server didn't write (unknown partner, wrong value, a partner twice, too long, two cookies…) gives
the starting values; each address takes only its method, and a switch flipped from another site (or without an
`Origin`) is refused; the cookie's `__Host-` name on https; the headers, on the stand-ins and in `_headers`; the
Worker's config has no account ID, nothing to provision, and runs the Worker only for the stand-ins; and Partner B, as
a new visitor gets it, loads none of Journear Passport's SDK in the real kit, while a visitor who flipped it on gets
it. `test/portal.test.tsx` checks the portal: one flip at a time (every switch waits while one is in flight), and the
log's plain words when a flip is refused, can't reach the server, or isn't kept by the browser.
`test/build-check.test.ts` checks the build's own checks on tiny made-up builds: the keys and environments it refuses,
and that a static import, a preload or a preconnect of anything of Journear Passport's is caught, while the add-on's
on-demand import (and the code panel's text naming the SDK) is not.

`test/journear-remembered.test.tsx` reloads the page (a fresh copy of every module over the same browser storage)
after connecting Journear Passport on both chains, and checks:

- with the switch off from the start, no connection is left on either chain (in the kit, in what it stored, in
  wagmi's stored connections), the widget would show "Connect wallet", the add-on reports it once, and nothing of the
  SDK is imported;
- while the settings are still loading, the remembered connection is left alone;
- when the settings then arrive with the switch on, the Stellar connection comes back as before (the kit's own
  reconnect when the wallet is added), with one entry in each list;
- a remembered connection to another Stellar wallet is not touched.

The tests read wagmi's EIP-6963 store (`config._internal.mipd`) to count its entries; the add-on doesn't touch it.

`test/solana-sui.test.tsx` checks the Solana and Sui part with Journear's real `@hana-id/sodax` (the installed one)
and a stand-in for the `createHana` client (no network, no window): the add-on lists Journear Passport on
`solana:devnet` and `sui:testnet` only, only on the chains configured, nothing once the wallet has stopped, and one
chain that can't be listed leaves the other; in the real kit with a Solana devnet slot and a Sui testnet slot, the
wallet is in both lists, connects through the kit, signs the kit's message on each, and leaves both lists when
unlisted; the widget's Solana send reaches the vault as it is, on devnet, a send to the user's own address is refused
before it (`solana_send_to_self`), and the Sui send is one split of the gas coin and one transfer. The Sui send's
signing needs a Sui node, so it is checked only end to end ("Trying it end to end", above).

## What was verified, and how (2026-12-01 and 2026-12-02)

- **Live, in headless Chromium against Journear Passport's hosted test environment**, with SDK 0.5.0 (the environment
  was redeployed 2026-12-01 to the same code as that SDK), on `http://localhost:5173` with the test app's key: the partner settings; the SDK
  downloaded only with the switch on (930 kB in 25 files on the dev server, 32 kB gzipped in 3 files on the production
  build) and none of it, and no request, for Partner B with the switch off (both builds); the hidden frame's handshake
  (the wallet joined the Stellar list, which happens only once the frame answers); one EVM announcement whose id
  stayed the same over three off/on cycles from the portal (the log says "the same entry as before" three times);
  in the picker, Journear Passport once in the EVM and the Stellar lists while on and absent from the EVM list while
  off, in every cycle; the live Sodax quote; no horizontal scrolling at 1280 and 390 px wide.
- **By the automated tests only** (a sign-in needs a person who reads the code): connecting, the connection
  ending when the switch turns off and coming back by itself, an explicit Disconnect kept across off/on, connecting
  through the hidden connector failing, and the remembered connections. The signature step was not run end to end.
- **The hosted copy, on 2026-12-02**, served locally the way the Worker serves it (`npx wrangler dev` on
  `http://localhost:5173`, the production build), in headless Chromium: Partner B with the switch off, "Nothing
  downloaded, no requests" and no request to Journear Passport, and none in its EVM list; flipping it on downloaded the
  SDK (3 files) and the hidden frame came up and answered (the wallet joined the Stellar list); the flip was kept after
  a reload, while a second browser still had Partner B off; Partner A listed Journear Passport in the EVM list; the
  headers on the page, its files and the stand-ins, with the Worker run only for the stand-ins; "not found" for
  `build/partner-defaults.json`, `.env.local`, `wrangler.jsonc` and `_headers`; both switches waiting while a flip is
  in flight; with the cookie refused, the switch stayed off and the log said the change wasn't kept; no horizontal
  scrolling at 1280 and 390 px wide. A hosted copy is deployed; until it is rebuilt from this version it runs SDK
  0.5.0, where Disconnect doesn't sign the user out.
- The remembered-connection clearing was also checked live on 2026-11-26 (with the SDK of that day), with seeded
  storage.
- **SDK 0.5.1's Disconnect ("Signing out", above): checked by the automated tests**, with the stand-in SDK answering
  as 0.5.1 does (and checked against the installed SDK's own code, below). A live check on the hosted copy follows its
  rebuild.

## Inside an iframe (Sodax's widget on a partner's page)

Tested in Chromium (with storage partitioning on, as shipped), Firefox and WebKit, with the widget framed by partner
pages on other sites:

- Journear Passport's hidden frame accepts only pages whose every surrounding page is registered for the app. So each
  partner's app registers **the widget's address and the partner's own page addresses**. An app that lists only the
  widget's address does not work on a partner's page.
- The approval window names the partner's app and shows the widget's address as the requesting site.
- The wallet's storage belongs to the partner's site: a user signs in once per partner site, and gets the same wallet.
- Sign-in works: the sign-in window is a normal top-level window.
- A partner page that borrows another partner's widget settings is refused.
