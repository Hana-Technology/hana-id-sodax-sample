# The Journear SDK in this repository

> The next section still describes the 0.8.0 tarballs. It changes when SDK 0.10.0 is on npm and `vendor/` goes away
> ([the steps](sdk-0.10.0-upgrade.md)).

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
sample uses all three: its error notices show `userMessage` ([When a service is busy](pages.md#when-a-service-is-busy)), and the Sign page has a
"Check in with no network fee" example that appears only when Journear offers it ([Check in with no network fee](pages.md#check-in-with-no-network-fee)).
0.4.1 over 0.4.0: the Journear Passport names (the wallet pickers show "Journear Passport"; codes and symbols
unchanged, so match on codes, never on messages, as this sample does), the user's shared name (`hana.getProfile()`,
`useProfile()`), the NEAR relay's refusals carry `transactionHash`, `nearReason` and `retryAfterS`, and the
wallet-picker icon is Journear's new mark. 0.4.0, over 0.3.1, added a **NEAR wallet**: `hana.near` (`accountId`,
`publicKey`, `signTransaction`, `signDelegateAction`, `signMessage`, `relay`, `activate`), `hana.addresses.near` and
`hana.exportKey('near')` (the React hook's `exportKey` is typed for Stellar and EVM only; call
`client.exportKey('near')`). Nothing in an app written for 0.3.x has to change, and `@hana-id/react` has no NEAR hook:
use `useHana().client.near` and `useHana().addresses.near`, as the NEAR step does. 0.3.1 added `disconnect`'s `reason:
'signed_out'` (Journear signed this device out: the sample's "Signed out" notice, [Signed out by Journear](pages.md#signed-out-by-journear)) and `launcher`'s `clickable`;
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
