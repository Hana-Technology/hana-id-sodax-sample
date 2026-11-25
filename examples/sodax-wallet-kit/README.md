# Journear Passport in Sodax's wallet kit: a worked example

Journear Passport gives people a wallet from a Google (or email) sign-in: no extension, no recovery phrase. This
example shows how Sodax's wallet kit (`@sodax/wallet-sdk-react`) can offer it as one more wallet, switched on per
partner, the way the kit already offers Privy email login as an opt-in. It is written for Sodax's developers: a
sample to read and copy from, not a package.

It is separate from the main sample app (which uses `@sodax/sdk` directly with React 18): Sodax's wallet kit needs
React 19, so this folder has its own `package.json`. It uses the same Journear SDK tarballs, from `../../vendor/`.

## What is here

| File | What it is |
|---|---|
| `src/journear/index.tsx` | The add-on: what the kit would ship as `@sodax/wallet-sdk-react/journear`. About 130 lines. |
| `src/widget/main.tsx` | A stand-in for Sodax's swap widget: the wallet provider set up when the page loads, the partner's settings fetched afterwards, and one `<JournearPassport … />` line. |
| `vite.config.ts` | The dev server, with a stand-in for Sodax's partner configuration service (`/swaps/widget/config/{appId}`) and a demo switch. |
| `patches/` | The proposed Stellar change for Sodax's kit, applied to the published 2.3.0 packages (below). |

## How it works, in four steps

1. **The widget starts as today.** Its wallet provider (`SodaxWalletProvider`) is set up when the page loads, before
   anything is known about the partner.
2. **The partner's settings arrive.** The widget already fetches each partner's settings (fee, fee receiver). Two more
   fields go there: `socialLogin` (the partner's switch) and `publishableKey` (the partner's Journear Passport key).
3. **Only if the switch is on**, the add-on loads Journear Passport's SDK (a dynamic `import()`), creates the wallet
   with the partner's key and adds it to the Stellar wallet list. On EVM nothing more is needed: the wallet announces
   itself (EIP-6963) and the kit's wagmi lists it.
4. **When the switch turns off** (or the component unmounts), the wallet leaves both lists, a connection to it ends
   and its hidden frame is removed.

```tsx
// inside <SodaxWalletProvider>, once:
<JournearPassport
  setting={partnerConfig?.journear}          // { socialLogin, publishableKey }, undefined while loading
  environment="sandbox-dev"                  // Journear Passport's test environment
  evmChains={[{ id: 84532, rpcUrl: 'https://sepolia.base.org' }]}
  stellarNetworkPassphrase={Networks.TESTNET}
  onError={reportToYourLogs}
/>
```

The wallet's Stellar id in the kit is `journear-passport` (`JOURNEAR_PASSPORT_MODULE_ID` from
`@hana-id/web/stellar-wallets-kit`). The kit's "Hana" calls (`useBatchConnect(['hana'])`, `useIsWalletInstalled`)
look for Hana Wallet, a different product, by any id containing "hana"; Journear Passport's default id, `hana-id`,
would be caught by them.

## The Stellar change this needs

Sodax's kit 2.3.0 builds its Stellar Wallets Kit once, with its built-in wallets only, and looks for Stellar wallets
only when it mounts. The proposed change (not in a Sodax release yet) adds:

- `config.STELLAR.modules`: extra Stellar Wallets Kit modules;
- `addStellarWalletModules` / `removeStellarWalletModules` from `@sodax/wallet-sdk-react/xchains/stellar`, to add or
  remove one after mount;
- the wallet's own error, as `cause`, when a Stellar signature fails (until now only "Failed to sign transaction").

The source change is on the branch `feat/stellar-wallet-modules` of `Hana-Technology/sodax-sdks` (a fork of Sodax's
repository). Here, `patches/` applies the same change to the published 2.3.0 build output with `patch-package` on every
`npm install`. Once Sodax publishes it, drop `patches/` and `patch-package` and move to that release.

## Run it

You need a Journear test app on `sandbox-dev` whose allowed origins include `http://localhost:5175`, and a Google
account Journear has added as a test user (the main sample's README, "Get a publishable key").

```sh
cp .env.example .env.local      # then put the app's pk_test_ key in PARTNER_PUBLISHABLE_KEY
npm install                     # installs the Journear SDK from ../../vendor/*.tgz and applies patches/
npm run dev                     # http://localhost:5175
npm run typecheck
npm run build
```

The page shows the kit's EVM and Stellar wallet lists. About a second after it loads (the partner settings), "Journear
Passport" appears in both; connect, sign a message, then use "Turn it off (demo)": the wallet leaves both lists and
the connection ends.

## What to copy

- `src/journear/index.tsx` as `src/journear/index.tsx` in `@sodax/wallet-sdk-react`, with a `./journear` entry in
  `package.json` and the build config, like `./privy`, and Journear Passport's SDK (`@hana-id/web`) as an optional peer
  dependency. Nothing outside that entry imports it.
- The one part that is not public API: taking the wallet out of wagmi's list when the switch turns off (EIP-6963 has no
  "gone" event). In the kit this belongs in its EVM provider, which owns the wagmi config.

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
  (through the platform API): that stops its sign-ins at once, even on pages that still have old settings cached.

## Signing out

Turning the switch off doesn't sign anyone out: as after closing the tab, the user stays signed in on that device for
that partner. Suspending the partner's app on Journear Passport's side ends its sign-ins. A user signs out themselves
from the wallet (the kit's disconnect), or on Passport Home.

## Cost when the switch is off

Measured on this example's production build (`npm run build`, Vite, minified):

| | Minified | Gzipped |
|---|---|---|
| The page's own code (Sodax's kit, React, the stand-in widget), main chunk | 7.96 MB | 2.09 MB |
| Journear Passport's SDK, loaded only when the switch is on (3 chunks) | 96 kB | 31 kB |

With the switch off, none of Journear Passport's SDK is downloaded (only the add-on's own few lines are in the main
chunk) and no request goes to Journear Passport.

## Inside an iframe (Sodax's widget on a partner's page)

Tested in Chromium (with storage partitioning on, as shipped), Firefox and WebKit, with the widget framed by partner
pages on other sites:

- Journear Passport's hidden frame accepts only pages whose every surrounding page is registered for the app. So each
  partner's app registers **the widget's address and the partner's own page addresses**. An app that lists only the
  widget's address does not work on a partner's page.
- The approval window names the partner's app and shows the widget's address as the requesting site.
- The wallet's storage belongs to the partner's site: a user signs in once per partner site, and gets the same wallet.
- Sign-in with Google works: the sign-in window is a normal top-level window.
- A partner page that borrows another partner's widget settings is refused.
