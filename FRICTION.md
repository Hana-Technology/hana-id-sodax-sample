# Friction log (for the Hana team, not part of the sample)

> This file is feedback for Hana from building this sample as a new partner would. It is not part of the partner
> flow: partners follow `README.md`. Delete it before sharing the sample outside Hana.

Built on 2026-11-06 against Hana ID SDK **0.2.0**, packed from `Hana-Technology/hana-id` `origin/develop` @ `8a797fe`,
using only the partner guide (`docs/integration.md`), the four package READMEs, the packages' type declarations and the
public sandbox-dev endpoints. Where I had to read Hana's internal source or docs to get unstuck, the entry says so.

Severity: **blocker** (a partner can't continue), **major** (a partner gets stuck, ships a bug, or needs to ask Hana),
**minor** (confusing or slower than it should be).

## Summary

| # | Severity | Area | Item |
|---|---|---|---|
| 1 | major | Docs: security | The guide's verifier accepts every app's tokens if `HANA_APP_ID` is unset |
| 2 | major | Docs / portal | No partner documentation of the partner portal; section 1 still says "send Hana" |
| 3 | major | Docs / portal | Where to find the app id (`app_…`) and the identity key pins is never said |
| 4 | major | Docs: Sodax | "Integrate and test on chain testnets" has no Sodax flow behind it |
| 5 | major | Dev loop | A busy port 5173 silently becomes an unallowed origin; the failure takes ~10 s and says `no_answer` |
| 6 | minor | SDK: React | `useHana().login()` takes no options: email sign-in in React needs `client.login({ method })` |
| 7 | minor | SDK | No way to know which sign-in methods the app offers before calling `login()` |
| 8 | minor | Packaging | `@sodax/types@2.1.0` in the install line doesn't match `@sodax/sdk` 2.2.0's pinned types |
| 9 | minor | Docs | The Support ID derivation leaves bit order and case unstated; no helper is exported |
| 10 | minor | Docs | The partner guide points at internal files and decision numbers a partner can't open |
| 11 | minor | Docs | The "Last verified" header is a long internal changelog |
| 12 | minor | Docs / product | "NEAR testnet" in the environment table reads like the wallet's chain; there is no NEAR wallet |
| 13 | minor | Docs: Sodax | Mainnet chains in a test app's `evm.chains`: allowed or not? And does the refusal come before or after the popup? |
| 14 | minor | Docs | `eth_signTransaction`: does Hana fill nonce, gas and fees, as it does for `eth_sendTransaction`? |
| 15 | minor | Packaging | Installing without the core tarball sends npm to the public registry for `@hana-id/core` |
| 16 | minor | SDK | The User ID (`sub`) isn't on the client; only inside the identity token |
| 17 | minor | Docs | Small mismatches between the guide and the types |

## Details

### 1. major: the guide's verifier accepts every app's tokens if `HANA_APP_ID` is unset

- **Where**: `docs/integration.md` section 15, "Verify it (Node, `jose`)"; also `examples/identity-verify/src/verify.ts`.
- **What a partner hits**: the snippet reads `const HANA_APP_ID = process.env.HANA_APP_ID!;` and passes
  `audience: HANA_APP_ID` to `jwtVerify`. If the variable is missing (a new deploy, a typo, a staging box), `audience`
  is `undefined` and **jose skips the audience check entirely**: a valid Hana token minted for any other partner's app
  verifies. I confirmed it with jose 6.2.13 (a token with `aud: app_OTHER` is accepted when `audience` is undefined).
  The comment right next to it says "mandatory: a token for another app must fail", which is exactly what silently stops
  happening. The issuer has the same `!` but fails loudly (`new URL('undefined/jwks.json')` throws).
- **Suggested fix**: throw at startup when either value is empty (the sample's `createHanaVerifier` does), and say so in
  rule 1. Consider exporting a ready-made verifier (`@hana-id/verify` or `@hana-id/core/identity-verify`) so partners
  don't copy the pinning and audience logic by hand.

### 2. major: no partner documentation of the partner portal

- **Where**: `docs/integration.md` section 1 "Get an app" and the `@hana-id/web` README "Before you start".
- **What a partner hits**: both say Hana registers apps during the pilot and that "the self-serve dashboard comes with
  batch C" (section 7 adds "the dashboard in batch C"). The partner portal is live at
  `https://hana-id-console-sandbox-dev.tingtc.workers.dev`, but nothing a partner receives says how to sign in, create
  a test app, read its publishable key, add an allowed origin, what the origin change's confirmation (step-up) looks
  like, or when the change takes effect. Section 15's `sub` row still says "the partner console (when it ships)".
  To write the README's portal steps I had to read `apps/console/README.md` and `docs/api.md` (internal), which only
  give the screen names (overview, origins, keys, login and sessions, signing, branding, suspend) and that origin
  changes go through a step-up and the env's change delay.
- **Suggested fix**: a "Partner portal" section in the guide (sign-in, create an app, keys, origins with the delay and
  step-up, settings, where the app id and pins are), and drop the "send Hana" wording or mark it as the fallback.

### 3. major: where do the app id and the identity key pins come from?

- **Where**: section 15 ("From Hana's partner console / your Hana app page. Not secrets." and "confirm the list with
  Hana out of band"); section 1 lists only the publishable key as what you get.
- **What a partner hits**: the backend needs `aud = app_…`, which the page never sees (the SDK takes only the
  `pk_test_` key and doesn't expose the app id), and the guide recommends pinning thumbprints that are published
  nowhere a partner can read. A partner either guesses, copies `aud` out of a decoded token (defeating the check), or
  skips pinning.
- **Suggested fix**: section 1: "you get the publishable key, the app id and the identity issuer with its pinned
  thumbprints"; show all three on the portal's app page; for sandbox-dev, list the current thumbprints in the guide.

### 4. major: "integrate and test on chain testnets" has no Sodax flow behind it

- **Where**: section 2 "Testnet quick start (Sodax)", section 11, `@hana-id/sodax` README "Test networks only".
- **What a partner hits**: the quick start binds `createSodaxEvmProvider` to Base Sepolia and the Stellar provider to
  the Stellar testnet, and says to "integrate and test on chain testnets". But Sodax has no testnet: its hub is Sonic
  mainnet and every `ChainKeys` entry is a mainnet (`@sodax/sdk` 2.2.0). No Sodax call can be made on Base Sepolia, so a
  partner following the quick start has a provider and nothing Sodax to do with it. What actually works with a test key
  is: Sodax quotes and `createIntent({ raw: true })` against mainnet (read-only), and the adapter's own
  `sendTransaction` / `waitForTransactionReceipt` with plain testnet transactions. The sample does exactly that and
  labels it.
- **Suggested fix**: say it plainly in section 11: "no Sodax swap can complete with a test key; you can test quotes and
  intent building (mainnet, read-only) and the adapter with ordinary testnet transactions". Show the
  build-before-the-click pattern (`raw: true`, then `provider.sendTransaction(tx)` in the click), since
  `sodax.swaps.swap()` awaits allowance and simulation before it signs.

### 5. major: a busy port 5173 silently becomes an unallowed origin

- **Where**: section 1 (origins are exact), section 3 (`no_answer` after ~10 s), section 5.
- **What a partner hits**: Vite (and most dev servers) move to 5174 when 5173 is taken, so the page runs on an origin
  that isn't allowed. The vault stays silent by design and the page learns it ~10 s later as
  `vault_unavailable` / `no_answer`, whose text lists three possible causes. I hit this for real: another dev server
  held `[::1]:5173` (IPv6 only), so `localhost:5173` in Chrome reached that server even with mine bound to
  `127.0.0.1:5173`.
- **Suggested fix**: in sections 1 and 5, recommend `strictPort` (Vite) or registering `http://localhost:*` for
  development, and mention the IPv4/IPv6 trap. If it's safe, a test-app-only hint in the error (`data.hint:
  'origin_not_allowed'` for `pk_test_` keys on loopback) would save a lot of guessing.

### 6. minor: `useHana().login()` takes no options

- **Where**: section 10 "React", `@hana-id/react` README, `UseHanaResult.login(): Promise<HanaAddresses>`.
- **What a partner hits**: section 4 shows `hana.login({ method: 'email', emailHint })`, but the React hook's `login`
  ignores its arguments (so `onClick={login}` works). A React partner who wants "Continue with Google" and "Continue
  with email" buttons has to discover `useHana().client.login({ method })`, which loses the hook's "failure lands in
  `error`, promise already handled" behaviour. I found it in the shipped `hooks.js`.
- **Suggested fix**: `login(options?: LoginOptions)` on the hook, ignoring a React event argument (check for
  `nativeEvent`), and an example of both methods in section 10.

### 7. minor: which sign-in methods does my app offer?

- **Where**: section 4 "Email login" ("off until Hana turns it on for your app").
- **What a partner hits**: there is no `hana.loginMethods` (the vault already reads them with `GET /v1/app`), so a page
  can't hide the email button when email is off; it finds out from `login_method_unavailable` after the click.
- **Suggested fix**: expose the app's methods on the client once `ready` resolves.

### 8. minor: the `@sodax/types` version in the install line

- **Where**: section 2 install line `npm install ./hana-id-sodax-0.2.0.tgz @sodax/types@2.1.0`, `@hana-id/sodax`
  README.
- **What a partner hits**: `@sodax/sdk` 2.2.0 (current since 2026-10-12) depends on `@sodax/types` **2.2.0** exactly.
  Following the guide literally installs 2.1.0 at the top level next to the SDK's own 2.2.0: two copies of the Sodax
  types, and the adapter's `IEvmWalletProvider` typed against the older one (2.2.0 added
  `sendTransaction(tx, options?: { expectedChainId })`). Sodax's own guidance is not to add `@sodax/types` separately
  at all. The sample installs 2.2.0 to match; type-checking passes against 2.2.0, but the adapter is only tested
  against 2.1.0.
- **Suggested fix**: "install the `@sodax/types` version your `@sodax/sdk` depends on" (or make the peer optional and
  type against a structural interface); test the adapter against the current Sodax release.

### 9. minor: the Support ID derivation is under-specified

- **Where**: section 15, `sub` row ("Crockford base32 of the first 5 bytes of the 16 the `sub`'s base64url encodes").
- **What a partner hits**: bit order, case and padding aren't stated, and there's no test vector, so a partner's
  backend can't be sure it computes the same ID the SDK shows. I read `packages/console-core/src/users.ts` (internal,
  not shipped) to confirm: most significant bit first, uppercase, 40 bits to exactly 8 characters.
- **Suggested fix**: export `supportIdFromSub(sub)` from `@hana-id/core` (it would also suit partner backends), and
  give one vector in the guide (the sample's tests use `0x0123456789…` to `HANA-04HM-ASW9`).

### 10. minor: the partner guide points at things a partner can't open

- **Where**: throughout `docs/integration.md`: `docs/batch-b-spec.md`, `docs/operations.md` "Releasing the SDK
  packages", `examples/identity-verify/src/verify.ts`, `apps/smoke/README.md` "Timings", `docs/identity-token-spec.md`,
  "build plan batch 8a/8b", `admin app:settings …`, and dozens of decision numbers (D39, D262, D405, …). The package
  READMEs say the guide lives "in the private Hana ID repository; ask Hana for a copy".
- **What a partner hits**: references that lead nowhere, and a sense of reading Hana's internal notes.
- **Suggested fix**: a partner edition of the guide (generated, or kept with a lint that bans internal paths and
  `D\d+` in it), shipped with the tarballs or published.

### 11. minor: the "Last verified" header

- **Where**: the top of `docs/integration.md`: one paragraph of ~20 branch names and decision numbers.
- **What a partner hits**: a wall of internal history before the first useful sentence.
- **Suggested fix**: keep "Last verified: <date>, SDK <version>" for partners and move the history to a changelog.

### 12. minor: "NEAR testnet" reads like the wallet's chain

- **Where**: `@hana-id/web` README's environment table ("Network: NEAR testnet"), section 3's `environment` comment.
- **What a partner hits**: Hana is introduced as NEAR-MPC based, the environment's network is "NEAR testnet", yet the
  wallets are Stellar and EVM and the SDK has no NEAR account or signer. (My own brief asked for "a NEAR testnet
  action"; there is none to show.)
- **Suggested fix**: one sentence in the guide's intro and the table: "NEAR testnet is where Hana derives keys; your
  users get Stellar and EVM wallets, and your app never talks to NEAR".

### 13. minor: mainnet chains in a test app's config, and when the refusal happens

- **Where**: section 2 step 4 ("test networks only"), section 11 (the EVM provider "must be in your `evm.chains`" and
  "opens the approval popup before its own chain check"), section 12 ("refuses … before any popup or policy").
- **What a partner hits**: to hand a Sodax mainnet intent to Hana's provider you must list Base mainnet (8453) in
  `evm.chains`. The guide reads as if a test app may not list mainnet chains at all; in practice `createHana` accepts
  them and only signing is refused. And it's unclear whether a test app's mainnet `sendTransaction` flashes the approval
  popup (opened in the click by `prepareApproval`) before the `mainnet_not_allowed` refusal or refuses first. I
  couldn't check it (no sign-in from automation).
- **Suggested fix**: state that mainnet chains may be configured on a test app (reads work, signing is `4100`), and
  what the user sees for that refusal through the Sodax provider.

### 14. minor: `eth_signTransaction` filling

- **Where**: section 8, EVM table: `eth_sendTransaction` "the SDK fills nonce, gas and fees"; `eth_signTransaction`
  only "approval".
- **What a partner hits**: it isn't said whether `eth_signTransaction` fills missing fields. The sample prepares a full
  EIP-1559 transaction (nonce, gas, fees, `chainId`) before the click to be safe.
- **Suggested fix**: one line saying which fields `eth_signTransaction` requires or fills.

### 15. minor: installing without the core tarball

- **Where**: section 2, the package table.
- **What a partner hits**: `@hana-id/web` and `@hana-id/sodax` depend on `@hana-id/core@^0.2.0` by range. Install web
  without the core tarball and npm asks the public registry for `@hana-id/core`; today that 404s (none of the four
  names exist on npm), but if the `@hana-id` scope isn't actually owned on npm, anyone could publish there and a
  partner who misses one tarball would install it.
- **Suggested fix**: make sure Hana owns the `@hana-id` npm org now (an empty org reserves it), and keep "install all
  four together" prominent. The sample's README says it.

### 16. minor: the User ID isn't on the client

- **Where**: section 4 "Support ID", section 15 (`sub` is "the user's User ID in the partner console").
- **What a partner hits**: `hana.supportId` exists, the User ID doesn't; the page has to decode an identity token to
  show it next to the Support ID.
- **Suggested fix**: consider `hana.userId` (it's not a secret and the token already carries it), or say in section 4
  that the User ID is read from the token.

### 17. minor: small mismatches between the guide and the types

- `hana.stellar.signMessage` resolves `{ signedMessage, signerAddress }`; section 8 shows `{ signedMessage }`.
- Section 11 says the adapter is "tested against mocks of the `@sodax/sdk` 2.1.0 call patterns"; the current Sodax is
  2.2.0 (see 8).
- The guide calls the release steps "Releasing the SDK packages" (operations.md) while partner-facing text elsewhere
  says Hana "sends you the tarballs"; nothing tells a partner to check the SHA-256 Hana sends. The sample keeps a
  `vendor/SHA256SUMS`.

## What worked well

- The tarballs installed cleanly with plain npm from `file:` paths (after deleting `node_modules` and the lockfile),
  and needed no Node polyfills on Hana's side. With `skipLibCheck` off, the `@hana-id/*` declarations report no errors
  (all ~1,600 errors come from `@sodax/sdk`'s dependencies, so the sample keeps `skipLibCheck` on).
- `createHana` with a malformed key throws a clear error; `vault_unavailable`'s `data.reason` (`no_answer`) and the
  error codes in section 13 were enough to write friendly messages for every failure the sample can hit.
- The EIP-1193 provider forwards read-only calls to the configured RPC, so nonce and fee preparation needed no second
  client.
- `useIdentityToken()` and the verification section are close to drop-in; the sample's backend test runs the guide's
  checks against a local ES256 issuer.

## Sodax-side notes (not Hana's)

- `@sodax/sdk` 2.2.0 needs a global `Buffer` in the browser (`bitcoinjs-lib` references it at load); Vite shows
  "Buffer is not defined". The sample sets it from the `buffer` package before the SDK loads.
- The Sodax bundle is ~4.5 MB minified; the sample lazy-loads the Sodax page.
- A 1 USDC (Base) to XLM quote was refused with "Input amount too low" (code -23); 0.002 ETH works.
