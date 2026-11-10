# Friction log (for the Hana team, not part of the sample)

> This file is feedback for Hana from building this sample as a new partner would. It is not part of the partner
> flow: partners follow `README.md`. Delete it before sharing the sample outside Hana.

Built on 2026-11-06 against Hana ID SDK **0.2.0**, packed from `Hana-Technology/hana-id` `origin/develop` @ `8a797fe`
(items 1–22). Re-checked the same day against the tarballs repacked from `develop` @ **`556ed46`** (the mainnet demo,
D427's friction fixes): items 23–28 came from that pass. Re-checked on 2026-11-09 against SDK **0.3.0**, packed from
`develop` @ **`85a42d3`** (the code going to sandbox-dev): the Summary's Status column is current for that build, and
the details keep the earlier notes with a new status line where something changed. Items 29–32 are new; 33 and 34 came
from adding Sodax's bridge on 2026-11-09 (built offline, against packaged code and types). Items 35–38 came on
2026-11-10, from a review of partner onboarding against the partner guide's update of sections 1 and 6 (Hana's
`feat/partner-onboarding` branch) and its staff runbook, and from the sample's limit messages. Using only the
partner guide (`docs/integration.md`), the four package READMEs, the packages' type declarations and the public
sandbox-dev endpoints. Where I had to read Hana's internal source or docs to get unstuck, the entry says so. Nothing
here was tried with a live session (no sign-in from automation): live prices and email sharing are read from the shipped
code and docs only.

Severity: **blocker** (a partner can't continue), **major** (a partner gets stuck, ships a bug, or needs to ask Hana),
**minor** (confusing or slower than it should be).

## Summary

| # | Severity | Area | Item | Status (0.3.0, `85a42d3`) |
|---|---|---|---|---|
| 1 | major | Docs: security | The guide's verifier accepts every app's tokens if `HANA_APP_ID` is unset | resolved |
| 2 | major | Docs / portal | No partner documentation of the partner portal; section 1 still says "send Hana" | resolved |
| 3 | major | Docs / portal | Where to find the app id (`app_…`) and the identity key pins is never said | resolved |
| 4 | major | Docs: Sodax | "Integrate and test on chain testnets" has no Sodax flow behind it | resolved |
| 5 | major | Dev loop | A busy port 5173 silently becomes an unallowed origin; the failure takes ~10 s and says `no_answer` | resolved |
| 6 | minor | SDK: React | `useHana().login()` takes no options: email sign-in in React needs `client.login({ method })` | resolved (sample now uses `login(options)`) |
| 7 | minor | SDK | No way to know which sign-in methods the app offers before calling `login()` | open (deferred by Hana) |
| 8 | minor | Packaging | `@sodax/types@2.1.0` in the install line doesn't match `@sodax/sdk` 2.2.0's pinned types | resolved |
| 9 | minor | Docs | The Support ID derivation leaves bit order and case unstated; no helper is exported | resolved (sample now uses `supportIdFromSub`) |
| 10 | minor | Docs | The partner guide points at internal files and decision numbers a partner can't open | resolved |
| 11 | minor | Docs | The "Last verified" header is a long internal changelog | resolved |
| 12 | minor | Docs / product | "NEAR testnet" in the environment table reads like the wallet's chain; there is no NEAR wallet | resolved |
| 13 | minor | Docs: Sodax | Mainnet chains in a test app's `evm.chains`: allowed or not? And does the refusal come before or after the popup? | resolved |
| 14 | minor | Docs | `eth_signTransaction`: does Hana fill nonce, gas and fees, as it does for `eth_sendTransaction`? | resolved |
| 15 | minor | Packaging | Installing without the core tarball sends npm to the public registry for `@hana-id/core` | mostly resolved |
| 16 | minor | SDK | The User ID (`sub`) isn't on the client; only inside the identity token | open (deferred by Hana) |
| 17 | minor | Docs | Small mismatches between the guide and the types | resolved |
| 18 | major | SDK: mainnet demo | SDK 0.2.0 refuses Base mainnet for a test key in the page: the vault exception alone won't enable Base | resolved |
| 19 | major | Docs / product: mainnet demo | The exception's rules (what counts toward $10, which price) and whether an app has it are invisible to the page | resolved (prices: 23, valuation: 26) |
| 20 | minor | SDK: EVM | A test app can't read Base mainnet through `hana.ethereum` either; a second client is needed for balances | open (narrower) |
| 21 | minor | SDK: Stellar | One Stellar network per `createHana`, but the Sodax Stellar provider signs for another | resolved |
| 22 | minor | SDK: Sodax adapter | `sodax.swaps.swap()` can't be used from a click as-is; the guide should show the build-then-send pattern for swaps | mostly resolved |
| 23 | major | Mainnet demo | Hana's prices aren't visible to the page, so the page's own cap check passes and Hana refuses | resolved |
| 24 | minor | Mainnet demo | The type and format of `data.usd` / `data.capUsd` aren't stated | resolved |
| 25 | minor | Mainnet demo | `mainnet_demo_unconfirmed` (`api_unavailable`) isn't in the guide | resolved |
| 26 | minor | Mainnet demo | What the demo can value isn't in the guide, so `mainnet_demo_unknown_call` can't be avoided up front | resolved |
| 27 | minor | Mainnet demo | `hana.mainnetDemo` is null for "off" and for "not known yet"; no React hook; the READMEs don't mention it | resolved (one gap: 32) |
| 28 | minor | Packaging | Shipped type comments cite decision numbers and internal docs; `MainnetDemo`'s says it holds a price table | mostly resolved |
| 29 | minor | Mainnet demo | The transaction's maximum fee can't be known before the click: the SDK fills gas and fees when it sends | new |
| 30 | minor | Docs | Section 12 still says "SDK 0.2.1" for what ships in 0.3.0 | new |
| 31 | minor | Email sharing | No way to read the current sharing state; the page infers it from the token's claim | new |
| 32 | minor | SDK: mainnet demo | `known` stays false forever if the vault never connects; the guide and README don't say so | new |
| 33 | major | Mainnet demo | Sodax's bridge is refused as `mainnet_demo_unknown_call`: Hana can't value its hub calls yet | new (being added) |
| 34 | minor | Mainnet demo | A stuck bridge has no recovery path Hana can sign under the demo: key export only | new |
| 35 | major | Onboarding: Google | Shared Google login on sandbox works only for Hana's Google test users; the partner guide doesn't say so | new |
| 36 | major | Onboarding / portal | Adding an origin (or a policy, a Google client, the email client) needs an on-chain owner; a later owner can't | documented (onboarding update) |
| 37 | minor | SDK: errors | `rate_limited` carries no retry time or window, so a page can't say how long to wait | new |
| 38 | minor | Key export | The export window's limit message says "Wait a minute" for a limit of 3 an hour | new |

## Details

### 1. major: the guide's verifier accepts every app's tokens if `HANA_APP_ID` is unset

- **Status (`556ed46`)**: **Resolved** (D427). The guide's verifier reads `HANA_APP_ID`, `HANA_IDENTITY_ISSUER` and `HANA_IDENTITY_PINS` once and throws with the setting's name when one is unset or malformed (an app id that isn't `app_…`, a non-`https` issuer, pins that aren't thumbprints); unpinned is the explicit `jwks-only`. The guide lists sandbox-dev's issuer and both thumbprints. The sample's `createHanaVerifier` already refused to start without its settings.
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

- **Status (onboarding update, 2026-11-10)**: section 1 now says, on purpose, what Hana needs from you (owners' Google addresses, a security contact, the app name and first origins; no Google client) and in what order (accept the invite first, then Hana registers the scope and creates the app). During the pilot Hana creates the app; the sample's README no longer says "Create a test app" and follows that order.
- **Status (`556ed46`)**: **Resolved** (D427). Section 1 is now "Your app and the partner portal": what Hana still does in the pilot, signing in by invite, the app page's tabs, origins as guarded changes with their delay, members. "Send Hana" is gone.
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

- **Status (`556ed46`)**: **Resolved** (D427). Section 1's table names the publishable key, the app id (the app page's header, with a Copy button) and the identity issuer with its pins, and where each one goes.
- **Where**: section 15 ("From Hana's partner console / your Hana app page. Not secrets." and "confirm the list with
  Hana out of band"); section 1 lists only the publishable key as what you get.
- **What a partner hits**: the backend needs `aud = app_…`, which the page never sees (the SDK takes only the
  `pk_test_` key and doesn't expose the app id), and the guide recommends pinning thumbprints that are published
  nowhere a partner can read. A partner either guesses, copies `aud` out of a decoded token (defeating the check), or
  skips pinning.
- **Suggested fix**: section 1: "you get the publishable key, the app id and the identity issuer with its pinned
  thumbprints"; show all three on the portal's app page; for sandbox-dev, list the current thumbprints in the guide.

### 4. major: "integrate and test on chain testnets" has no Sodax flow behind it

- **Status (`556ed46`)**: **Resolved** (D427). Section 2 says "Sodax has no testnet" up front, with a table of what works with a test key (quotes and `createIntent({ raw: true })` read-only, the adapters with testnet transactions) and what doesn't.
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

- **Status (`556ed46`)**: **Resolved** (D427). Sections 1 and 3 show `strictPort` and the 5173/5174 case; `no_answer` now comes after about 3 s (not 10) and its `data.origin` and message name the page's origin. A distinct `origin_not_allowed` hint was rejected on purpose (it would tell any framing page whether a key or origin is valid). The sample's README now says 3 s.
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

- **Status (0.3.0)**: **Resolved**, and the sample's Connect page now uses `useHana().login({ method, emailHint })`.
- **Status (`556ed46`)**: **Resolved** (D427, in the `556ed46` tarballs). `useHana().login(options)` passes `{ method, emailHint }` and ignores an event argument; the React README and section 10 show it. The sample's Connect page still calls `client.login({ method })`, which keeps working; switching it is optional.
- **Where**: section 10 "React", `@hana-id/react` README, `UseHanaResult.login(): Promise<HanaAddresses>`.
- **What a partner hits**: section 4 shows `hana.login({ method: 'email', emailHint })`, but the React hook's `login`
  ignores its arguments (so `onClick={login}` works). A React partner who wants "Continue with Google" and "Continue
  with email" buttons has to discover `useHana().client.login({ method })`, which loses the hook's "failure lands in
  `error`, promise already handled" behaviour. I found it in the shipped `hooks.js`.
- **Suggested fix**: `login(options?: LoginOptions)` on the hook, ignoring a React event argument (check for
  `nativeEvent`), and an example of both methods in section 10.

### 7. minor: which sign-in methods does my app offer?

- **Status (onboarding update, 2026-11-10)**: still **open**. Email login is now turned on by the app's owners (the app's **Email login** page, two steps, the second by an on-chain owner and timelocked), not by Hana; the sample's README says so.
- **Status (`556ed46`)**: **Open**, deferred by Hana (D427). A page still learns that email is off from `login_method_unavailable` after the click.
- **Where**: section 4 "Email login" ("off until Hana turns it on for your app"; now "until an owner turns it on").
- **What a partner hits**: there is no `hana.loginMethods` (the vault already reads them with `GET /v1/app`), so a page
  can't hide the email button when email is off; it finds out from `login_method_unavailable` after the click.
- **Suggested fix**: expose the app's methods on the client once `ready` resolves.

### 8. minor: the `@sodax/types` version in the install line

- **Status (`556ed46`)**: **Resolved** (D427). The install line says "the `@sodax/types` your `@sodax/sdk` uses"; `@hana-id/sodax` is typed and tested against 2.2.0 (peer `^2.2.0`) and honours 2.2.0's `expectedChainId`.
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

- **Status (0.3.0)**: **Resolved**, and the sample now uses `supportIdFromSub` from `@hana-id/core/support-id`, on the Identity page and in `server/app.ts`.
- **Status (`556ed46`)**: **Resolved** (D427). `supportIdFromSub` is exported from `@hana-id/core` (and `@hana-id/core/support-id`), with the format and the test vector `u1_ASNFZ4mrze8BI0VniavN7w` → `HANA-04HM-ASW9` in the core README. The sample still has its own copy (`src/identity/support-id.ts`, same vector); it can switch to the export.
- **Where**: section 15, `sub` row ("Crockford base32 of the first 5 bytes of the 16 the `sub`'s base64url encodes").
- **What a partner hits**: bit order, case and padding aren't stated, and there's no test vector, so a partner's
  backend can't be sure it computes the same ID the SDK shows. I read `packages/console-core/src/users.ts` (internal,
  not shipped) to confirm: most significant bit first, uppercase, 40 bits to exactly 8 characters.
- **Suggested fix**: export `supportIdFromSub(sub)` from `@hana-id/core` (it would also suit partner backends), and
  give one vector in the guide (the sample's tests use `0x0123456789…` to `HANA-04HM-ASW9`).

### 10. minor: the partner guide points at things a partner can't open

- **Status (`556ed46`)**: **Resolved** for the guide and the four READMEs (D427: a test bans internal paths and decision numbers there). The shipped `.d.ts` comments still cite them: item 28.
- **Where**: throughout `docs/integration.md`: `docs/batch-b-spec.md`, `docs/operations.md` "Releasing the SDK
  packages", `examples/identity-verify/src/verify.ts`, `apps/smoke/README.md` "Timings", `docs/identity-token-spec.md`,
  "build plan batch 8a/8b", `admin app:settings …`, and dozens of decision numbers (D39, D262, D405, …). The package
  READMEs say the guide lives "in the private Hana ID repository; ask Hana for a copy".
- **What a partner hits**: references that lead nowhere, and a sense of reading Hana's internal notes.
- **Suggested fix**: a partner edition of the guide (generated, or kept with a lint that bans internal paths and
  `D\d+` in it), shipped with the tarballs or published.

### 11. minor: the "Last verified" header

- **Status (`556ed46`)**: **Resolved** (D427): one line, "Last verified against code: 2026-11-06, SDK 0.2.0".
- **Where**: the top of `docs/integration.md`: one paragraph of ~20 branch names and decision numbers.
- **What a partner hits**: a wall of internal history before the first useful sentence.
- **Suggested fix**: keep "Last verified: <date>, SDK <version>" for partners and move the history to a changelog.

### 12. minor: "NEAR testnet" reads like the wallet's chain

- **Status (`556ed46`)**: **Resolved** (D427): a "NEAR is Hana's chain, not your users'" box at the top of the guide.
- **Where**: `@hana-id/web` README's environment table ("Network: NEAR testnet"), section 3's `environment` comment.
- **What a partner hits**: Hana is introduced as NEAR-MPC based, the environment's network is "NEAR testnet", yet the
  wallets are Stellar and EVM and the SDK has no NEAR account or signer. (My own brief asked for "a NEAR testnet
  action"; there is none to show.)
- **Suggested fix**: one sentence in the guide's intro and the table: "NEAR testnet is where Hana derives keys; your
  users get Stellar and EVM wallets, and your app never talks to NEAR".

### 13. minor: mainnet chains in a test app's config, and when the refusal happens

- **Status (`556ed46`)**: **Resolved** (D427, D428). Section 2 step 4: a test app may list mainnet chains in `evm.chains` (reads work, signing and switching are refused); section 11: through the EVM adapter the popup opens in the click and closes at once when the refusal comes.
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

- **Status (`556ed46`)**: **Resolved** (D427). Section 8's EVM table: `eth_signTransaction` fills a missing nonce, gas and fees as `eth_sendTransaction` does, but neither queues nor broadcasts. The sample still prepares every field itself, which stays correct.
- **Where**: section 8, EVM table: `eth_sendTransaction` "the SDK fills nonce, gas and fees"; `eth_signTransaction`
  only "approval".
- **What a partner hits**: it isn't said whether `eth_signTransaction` fills missing fields. The sample prepares a full
  EIP-1559 transaction (nonce, gas, fees, `chainId`) before the click to be safe.
- **Suggested fix**: one line saying which fields `eth_signTransaction` requires or fills.

### 15. minor: installing without the core tarball

- **Status (`556ed46`)**: **Mostly resolved.** Section 2 calls `@hana-id/*` "the reserved scope" and says to install every package, core included, from its tarball, never from a registry. Whether Hana actually owns the npm org isn't something a partner can check; Hana deferred the rest (D427).
- **Where**: section 2, the package table.
- **What a partner hits**: `@hana-id/web` and `@hana-id/sodax` depend on `@hana-id/core@^0.2.0` by range. Install web
  without the core tarball and npm asks the public registry for `@hana-id/core`; today that 404s (none of the four
  names exist on npm), but if the `@hana-id` scope isn't actually owned on npm, anyone could publish there and a
  partner who misses one tarball would install it.
- **Suggested fix**: make sure Hana owns the `@hana-id` npm org now (an empty org reserves it), and keep "install all
  four together" prominent. The sample's README says it.

### 16. minor: the User ID isn't on the client

- **Status (`556ed46`)**: **Open**, deferred by Hana (D427). The sample still decodes the identity token to show the User ID.
- **Where**: section 4 "Support ID", section 15 (`sub` is "the user's User ID in the partner console").
- **What a partner hits**: `hana.supportId` exists, the User ID doesn't; the page has to decode an identity token to
  show it next to the Support ID.
- **Suggested fix**: consider `hana.userId` (it's not a secret and the token already carries it), or say in section 4
  that the User ID is read from the token.

### 17. minor: small mismatches between the guide and the types

- **Status (`556ed46`)**: **Resolved.** Section 8 shows `{ signedMessage, signerAddress }`; section 11 says the adapter is typed against `@sodax/types` 2.2.0; every README says Hana sends SHA-256 checksums to check.
- `hana.stellar.signMessage` resolves `{ signedMessage, signerAddress }`; section 8 shows `{ signedMessage }`.
- Section 11 says the adapter is "tested against mocks of the `@sodax/sdk` 2.1.0 call patterns"; the current Sodax is
  2.2.0 (see 8).
- The guide calls the release steps "Releasing the SDK packages" (operations.md) while partner-facing text elsewhere
  says Hana "sends you the tarballs"; nothing tells a partner to check the SHA-256 Hana sends. The sample keeps a
  `vendor/SHA256SUMS`.

### 18. major: SDK 0.2.0 refuses Base mainnet for a test key in the page

- **Status (`556ed46`)**: **Resolved** (D428, in the `556ed46` tarballs). The vault announces the demo to the SDK (`hana.mainnetDemo`, `evmChains: [8453]`), and the EIP-1193 provider's early test-key check now lets exactly those chains through, so `wallet_switchEthereumChain` to 8453 and Base transactions reach the vault, which decides each one. The sample dropped its "Base needs an SDK update" text. Read from the shipped JS and types; not tried with a live session (no sign-in from automation).
- **Where**: `@hana-id/web` `dist/lib/client/ethereum.js`, `#testnetOnly`: called from `#chainParam`
  (`wallet_switchEthereumChain`) and `#txCall` (every `eth_sendTransaction` / `eth_signTransaction`). For a
  `pk_test_` app any chain outside `TEST_EVM_CHAINS` throws `4100 mainnet_not_allowed` before the vault is asked.
- **What a partner hits**: the sandbox "mainnet demo" exception is described as a vault change. Stellar mainnet is only
  refused by the vault (the Stellar signer passes the passphrase through), so Stellar → Base can work once the vault
  allows it. Base can't: `createSodaxEvmProvider(client, { chainId: 8453 })` calls `wallet_switchEthereumChain` first,
  and the page-side check refuses it whatever the vault says. Base → Stellar swaps and USDC/EURC approvals on Base stay
  at `4100` until the SDK changes too. (Read from the shipped JS; not tried with a live session.)
- **Suggested fix**: let the vault tell the SDK which mainnet chains the app may sign for (in the handshake or
  `GET /v1/app`) and use that instead of the static testnet list, or ship a 0.2.x for the demo app. Say in the
  exception's notes that it needs SDK ≥ that version.

### 19. major: the demo exception's rules aren't visible to the page

- **Status (0.3.0)**: **Resolved.** The prices are on `hana.mainnetDemo.prices` (23), and section 12 lists what the demo can value (26).
- **Status (`556ed46`)**: **Mostly resolved** (D428). Whether the app has the demo, and its rules, are on the client: `hana.mainnetDemo` (`evmChains`, the Stellar passphrase, `txCapUsd: '9.99'`, the price table's review and expiry dates) and `mainnetDemoChanged`; the sample shows them on Balances and Sodax swap. A cap refusal has its own reason, `mainnet_demo_over_cap`, with `data.usd` and `data.capUsd`, and the others theirs (`mainnet_demo_unknown_call`, `mainnet_demo_unpriced`, `mainnet_demo_prices_stale`); the sample maps each to a plain message. Section 12 says the cap is $9.99 per transaction, fee included, valued with Hana's own deliberately high prices for ETH, XLM, USDC and EURC. What's left: the prices themselves (23), and which requests can be valued (26).
- **Where**: the exception as described (mainnet Base and Stellar, per-transaction cap < $10, a red "Real funds, test
  custody" warning, a warning above $10 held).
- **What a partner hits**: to avoid sending users into a refusal, the page pre-checks the cap, but it has to guess how
  Hana values a transaction: which price source, the input or the output, whether an ERC-20 `approve` (value 0, but an
  allowance for $9 of USDC) or a Stellar `change_trust` counts, and whether Sodax's asset-manager call is decoded so the
  ETH `value` is what's priced. The sample values both sides with Sodax's oracle, refuses at $10 and aims "Max" at $9.
  There's also no way to know whether an app has the exception: no flag on the client, so the page can't say "this
  app can't sign mainnet" up front; it shows the buttons and explains the `4100` after the click. And the refusal
  carries the same `reason` (`mainnet_not_allowed`) as a plain test app; a cap refusal would need its own reason
  (`over_demo_cap`?) to be told apart.
- **Suggested fix**: document the valuation (and expose the vault's USD estimate in the approval window), add
  `hana.mainnetDemo` (or the allowed chains, item 18) to the client, and give the cap its own `data.reason`.

### 20. minor: no Base mainnet reads through `hana.ethereum` for a test app

- **Status (`556ed46`)**: **Open, narrower.** With the demo on, a test app can switch `hana.ethereum` to 8453 and read through it. Without it, switching is refused, yet section 2 step 4 says reads "work there" for mainnet chains in `evm.chains`, while section 8 says reads go to the *current* chain's `rpcUrl`: which is it? The sample keeps its own viem client for balances either way.
- **Where**: the same `#testnetOnly` (item 18), section 8's "read-only methods are forwarded to the chain's rpcUrl".
- **What a partner hits**: reads go to the provider's current chain only, and a test app can't switch to 8453, so
  `eth_getBalance` on Base mainnet isn't possible through Hana even though 8453 is in `evm.chains`. The sample reads
  balances with its own viem client; fine, but worth one line in the guide ("for balances on other chains, use your own
  RPC client").

### 21. minor: one Stellar network per `createHana`, another for the Sodax provider

- **Status (`556ed46`)**: **Resolved** (D428). Section 12: the passphrase passed to `hana.stellar.signTransaction` (the Sodax Stellar provider's) wins, the approval window shows it, and `getNetwork()` still reports `createHana`'s. The sample's providers comment says so.
- **Where**: `createHana({ stellar: { networkPassphrase } })`, `createSodaxStellarProvider(hana, { networkPassphrase })`.
- **What a partner hits**: the sample keeps `createHana`'s Stellar network on the testnet (the Sign page) and builds the
  Sodax provider with the pubnet passphrase, which it passes on every signature. It works, but `hana.stellar.getNetwork()`
  then reports `TESTNET` while the provider signs pubnet transactions, and the guide doesn't say whether the vault
  checks the passphrase against the app's config, or whether the approval window shows which network it is signing
  for (it should, loudly, for the demo).
- **Suggested fix**: say in section 11 that the provider's passphrase wins, and show the network in the approval window.

### 22. minor: swaps need the build-then-send pattern; the guide shows `swap()`

- **Status (`556ed46`)**: **Mostly resolved** (D427). Section 11 now has "Build before the click" (`createIntent({ raw: true })`, then `evmProvider.sendTransaction(tx)` in the click) and points at `hana.prepareApproval()`. What `swap()` does after signing (`submitTx`, the relay fallback, status polling) is still the partner's to reverse-engineer from Sodax.
- **Where**: section 11, the `@hana-id/sodax` README ("call `sendTransaction` from the user's click").
- **What a partner hits**: `sodax.swaps.swap({ raw: false, walletProvider })` awaits allowance and simulation before it
  signs, so Hana's window opens outside the click (blocked, then the launcher button). The sample builds with
  `createIntent({ raw: true })`, sends with the provider in the click, then repeats what `swap()` does after signing:
  `sodax.api.swaps.submitTx`, with `relayTxAndWaitPacket` + `postExecution` as the fallback, and polls
  `getDetailedStatus`. That's about 60 lines a partner shouldn't have to reverse-engineer from Sodax's source.
  `hana.prepareApproval()` at the top of the click is the other way and is documented on `HanaClient`, but not in the
  Sodax section.
- **Suggested fix**: a "Sodax swap from a click" recipe in section 11 (either pattern), or a helper in `@hana-id/sodax`
  that takes a built intent and does send + submit + status.

### 23. major: Hana's demo prices aren't visible to the page

- **Status (0.3.0)**: **Resolved.** `hana.mainnetDemo.prices` is `{ source, atMs, assets }` with `usd`, `usdMicros` and `source` per asset, the same numbers the vault uses. The sample's Max and pre-check use them (`hanaPricing`, `hanaMaxAmount`, `checkHanaCap`); `amountUnderCap` remains only for `prices === null` and as the fallback when Hana's max doesn't help. The maximum fee is the one estimate left (29).
- **Where**: section 12 ("Hana values each request with its own, deliberately high prices (not the page's price
  source)"); `MainnetDemo` carries `pricesReviewedAt` and `pricesValidUntilMs` but no prices.
- **What a partner hits**: the page can read the cap (`txCapUsd`) but not how Hana will value the request, so its own
  pre-check (Sodax's oracle) says "under $9.99" and Hana then refuses with `mainnet_demo_over_cap`. "Deliberately high"
  is a lot: Hana's table (read from `packages/core/src/mainnet-demo.ts` and the mainnet demo spec, both internal) prices
  ETH at $8,000, XLM at $1.00, USDC at $1.05 and EURC at $1.35. At those prices the cap is about 0.00124 ETH and about
  9.9 XLM, so the sample's "Max $9" of ETH or XLM, valued at market, is refused every time, and for XLM the window
  between Sodax's measured minimum (about 6.6 XLM) and Hana's cap is narrow. The sample can't fix this from the docs:
  it explains that Hana's prices are higher, and after a refusal scales the amount by `data.usd` / `data.capUsd`
  (`amountUnderCap`) and offers it in one click. A partner without that would just see "over the limit" for an amount
  their own page showed at $9.
- **Suggested fix**: put the price table on `hana.mainnetDemo` (`prices: { ETH: '8000', … }`, per chain and asset) or
  list it in section 12, so a page can aim under Hana's value; or offer `hana.estimateMainnetDemo(tx)` that returns
  the vault's value without opening a window.

### 24. minor: the type and format of `data.usd` and `data.capUsd`

- **Status (0.3.0)**: **Resolved.** Section 12 says they are strings such as `"$12.40"`, always rounded up to the cent, and to compare numbers with `usdMicros`. The sample's parser now accepts only that form.
- **Where**: section 12 ("`mainnet_demo_over_cap` (`data.usd`, `data.capUsd`)"), the `MainnetDemo` doc comment.
- **What a partner hits**: nothing says whether these are numbers, micros like `txCapUsdMicros`, or strings. They are
  display strings such as `"$12.40"` (rounded up to the cent; read from `packages/web/src/vault/signing.ts`). The
  sample parses `"$12.40"`, `"12.40"` and numbers to be safe.
- **Suggested fix**: one line: "`data.usd` and `data.capUsd` are strings like `"$12.40"`, rounded up", and perhaps
  `data.usdMicros` for arithmetic (the cap already has `txCapUsdMicros`).

### 25. minor: `mainnet_demo_unconfirmed` isn't in the guide

- **Status (0.3.0)**: **Resolved.** Listed in section 12 and in section 13's `api_unavailable` reasons.
- **Where**: section 12's refusal list; section 13.
- **What a partner hits**: before each demo signature the vault re-checks with Hana's API that the demo is still on;
  when that check fails it refuses with `api_unavailable` and `data.reason: 'mainnet_demo_unconfirmed'` (found in
  `packages/web/src/vault/vault.ts`). The guide lists the four `4100` reasons only, so a page shows a generic "Hana's
  service didn't answer". The sample maps it to "couldn't confirm the demo just now, try again".
- **Suggested fix**: add it to section 12's list (and to `api_unavailable`'s reasons in section 13).

### 26. minor: what the demo can value isn't in the guide

- **Status (0.3.0)**: **Resolved.** Section 12 has the table of what is valued and how, and what is refused.
- **Where**: section 12 (`mainnet_demo_unknown_call`).
- **What a partner hits**: the vault refuses anything it can't value, but the guide doesn't say what it can: plain
  sends, ERC-20 `transfer`/`approve` of the priced tokens (an approval valued at its amount, so an unlimited approval
  is refused), Sodax asset-manager deposits with Sodax's own hub calls, Stellar payments, `createAccount`,
  `changeTrust` (fee only), and the Sodax Soroban deposit; typed data, Stellar auth entries and fee bumps are refused
  (all from the internal spec). A partner can't tell in advance whether, say, a `Permit`-based flow or a path payment
  will work, or why a request came back `unknown_call`. The fee counts toward the cap too (the guide says "fee
  included", which is enough for that part).
- **Suggested fix**: a short table in section 12 of what the demo values and how (the spec's "What can be valued").

### 27. minor: `hana.mainnetDemo` is null both for "off" and "not known yet"

- **Status (0.3.0)**: **Resolved.** `hana.mainnetDemoKnown`, `useMainnetDemo()` returning `{ demo, known }`, section 12 promises the state is final at `ready`, and the web and React READMEs cover it. The sample dropped its own hook and watcher. One gap: 32.
- **Where**: `HanaClient.mainnetDemo` ("or null (not on, a production env, or before the vault connected)"), section
  12, `@hana-id/react`.
- **What a partner hits**: a page that reads `hana.mainnetDemo` at first render says "off" for an app that has it on.
  The sample waits for `hana.ready` before it says "off" (the vault announces the demo before `ready`, which I read in
  the vault's source: the guide doesn't promise that order), and keeps listening to `mainnetDemoChanged`. There is no
  React hook for it, so the sample has its own (`useMainnetDemo`). And the four READMEs don't mention `mainnetDemo` at
  all; only section 12 of the guide does.
- **Suggested fix**: say in section 12 that the state is final once `ready` resolves (or add a `mainnetDemoKnown`
  flag), add `useMainnetDemo()` to `@hana-id/react`, and one line in the web README's client table.

### 28. minor: internal references in the shipped types, and one version for different builds

- **Status (0.3.0)**: **Mostly resolved.** No decision numbers or internal paths in the shipped `.d.ts` files any more, and `MainnetDemo`'s comment is accurate about the prices. Left: `.js` comments still cite them (e.g. `@hana-id/react` `email-sharing.js`, "D411"), and repacks from `develop` still all say `0.3.0`, so only the SHA-256 tells two builds apart.
- **Where**: `@hana-id/web` `dist/lib/client/client.d.ts` (and others): "Hana's mainnet demo exception for this app
  (D428; docs/integration.md "Test and live keys")", "Sent only by a dev testnet build of the vault, for apps Hana
  staff switched on"; the `@hana-id/react` store's "docs/batch-b-spec.md, React", "batch C15".
- **What a partner hits**: D427's lint keeps decision numbers and internal paths out of the guide and the READMEs, but
  the editor tooltips a partner reads most are the `.d.ts` comments, which still have them. `MainnetDemo`'s comment
  also says it holds "Hana's price table", but it holds only the table's dates (see 23).
  Separately, these tarballs are still version 0.2.0 although they differ from the 0.2.0 built from `8a797fe`: the
  guide marks features "SDK releases after 0.2.0" while `package.json` says 0.2.0, so a partner can't tell which build
  they have except by the SHA-256. (In this repo, the already-running Vite dev server kept serving its pre-bundled copy
  of the old SDK after the tarballs were replaced, and the demo state read "off"; a restart with `--force` is needed.)
- **Suggested fix**: extend the lint to the emitted `.d.ts` files, fix `MainnetDemo`'s comment, and give repacked
  tarballs a prerelease version (`0.2.1-dev.556ed46`).

### 29. minor: the maximum fee isn't known before the click

- **Where**: section 12 ("Value what you're about to send, plus the transaction's maximum fee in the native asset, at
  these prices"), section 8 ("the SDK fills nonce, gas and fees").
- **What a partner hits**: the page is told to add the transaction's maximum fee, but with the provider filling gas and
  fees at send time that number doesn't exist yet when the page aims Max or checks the cap before the click. The
  sample subtracts a fixed upper bound (0.00005 ETH or 0.5 XLM, the gas it keeps back anyway) and leaves a 2% margin on
  prices. The formula (`gas × (2 × baseFee + priority)`) is only in the shipped JS.
- **Suggested fix**: state the fill rule in section 8, or offer `hana.estimateMainnetDemo(tx)`, or say how a page should
  bound the fee (a reasonable reserve per network).

### 30. minor: section 12 says "SDK 0.2.1"

- **Where**: section 12: "What the SDK shows of it (SDK 0.2.1; the `prices` field and `mainnetDemoKnown` need a current
  vault)".
- **What a partner hits**: the tarballs are 0.3.0, and "needs a current vault" gives no way to tell which vault a page
  has beyond `prices` being null.
- **Suggested fix**: name the SDK release that has them, and say `prices` null means "older vault" (it already does, one
  paragraph on).

### 31. minor: no way to read whether the user is sharing their email

- **Where**: section 15 "Email sharing" (`emailStatus` "on Hana's side"), `useEmailSharing()` (`state` is null until an
  answer on this page).
- **What a partner hits**: the page learns the current state only from the token's `email` claim, so it can't tell
  "never asked" from "declined" from "setting off" before the user presses the button (the setting shows up as
  `email_sharing_unavailable` after the click). The guide mentions `emailStatus` without saying how a partner reads it.
  The sample infers shared from the claim and shows the last answer from the hook.
- **Suggested fix**: `hana.emailSharing` (`'off' | 'not_shared' | 'shared'`) on the client, or say in the guide that the
  claim is the only signal.

### 32. minor: `known` stays false if the vault never connects

- **Where**: `useMainnetDemo()` / `mainnetDemoKnown` (types: "It stays false if the vault never connected"); section 12
  and the READMEs say only "false until `ready` resolves".
- **What a partner hits**: on a wrong origin or key the demo stays "not known yet" forever, so the page has to look at
  `useHana().error` (`vault_unavailable`) to say "Hana didn't load" instead of "checking…" (the sample does).
- **Suggested fix**: one line in section 12, or a third `known` state.

### 33. major: Sodax's bridge is refused by the mainnet demo

- **Where**: section 12, what the demo can value; `mainnet_demo_unknown_call`.
- **What a partner hits**: a built bridge is a Sodax asset-manager deposit like a swap, but its hub calls are four, not
  two, so the vault's value check doesn't recognise them and refuses before any window. Section 12 doesn't say bridges are
  out, so `unknown_call` looks like a page bug. Hana is adding it; the sample maps the refusal to a plain "Hana couldn't
  value this bridge, nothing was signed, use Swap".
- **Suggested fix**: ship the vault change, and list bridges (and swap-only until then) in section 12's table.

### 34. minor: a stuck bridge can't be recovered through Hana under the demo

- **Where**: Sodax's `sodax.recovery` (`withdrawHubAsset`), section 12.
- **What a partner hits**: a bridge that fails on the hub has no automatic refund, and Sodax's recovery signs a
  `sendMessage` to its `connection` contract, which the demo refuses as a call it can't value (inferred from the packaged
  code). The sample tells the user to export the key or contact Hana support. A partner with a real user needs a clearer
  story.
- **Suggested fix**: say in section 12 what happens to funds stuck on Sodax's hub under the demo.

### 35. major: shared Google login on sandbox works only for Hana's test users

- **Where**: section 1 (what Hana needs from you), section 6 (shared or your own client); the staff runbook's onboarding
  step 0 is the only place that says it.
- **What a partner hits**: Hana's Google consent screen is in **testing** mode, so Google lets only the accounts Hana
  added as test users sign in through the shared client (and the portal's). A partner's developer or tester who isn't
  listed gets Google's "Access blocked: … has not completed the Google verification process" and never reaches Hana,
  so nothing in the SDK's errors points at the cause. A hosted demo has the same wall for every visitor. Email login
  isn't affected.
- **Suggested fix**: say it in section 1's "What Hana needs from you" (the Google address of everyone who will sign
  in, up to Google's 100 test users per project) and in section 6's table; the sample's README now does.

### 36. major: adding an origin needs an on-chain owner

- **Status (onboarding update, 2026-11-10)**: **documented**. Section 1 explains on-chain owners, the line other owners
  see instead of the forms, and how an on-chain owner adds a later owner (scope page, **Propose: set the on-chain owners
  to your organisation's owners**, timelock, **Execute**). The sample's README follows it.
- **Where**: section 1 "On-chain owners" and "Allowed origins"; section 6.
- **What a partner hits**: an owner in the portal isn't necessarily allowed to add an origin, propose a policy, add a
  Google client or finish turning on email login: that takes an owner on Hana's contract. The first owner is one once
  Hana registers the scope; an owner invited afterwards isn't until an on-chain owner proposes it and the timelock
  passes. A team whose only on-chain owner is away can't add an origin (removing one still works for every owner).
- **Suggested fix**: keep the portal's line naming the on-chain owners; consider letting Hana staff's "Propose origins"
  fallback be requested from the portal, and say in the invite flow whether the new owner will be on chain.

### 37. minor: `rate_limited` doesn't say how long to wait

- **Where**: section 13 (`rate_limited`: "back off"), section 4 (key export, 3 an hour), section 15 (identity tokens:
  per minute and per hour); the vault's error mapping (read in Hana's source: the API's `Retry-After` stays in the
  vault, and the page gets "Too many requests, try again later").
- **What a partner hits**: one code covers a per-minute limit, an app's hourly identity-token quota, the app's daily
  login quota and the key export's hourly limit, with no retry time and no window. A page can't tell "try again in a
  minute" from "try again tomorrow". The sample says "busy, a few minutes" for most, and names the limit for key
  exports and identity tokens (`limitText`), reading `data.retryAfterMs` / `retryAfterS` if a later SDK sends one.
- **Suggested fix**: pass the API's retry time through as `data.retryAfterMs` (and the window, `data.limit:
  'minute' | 'hour' | 'day'`) on `rate_limited`.

### 38. minor: the export window's limit message understates the wait

- **Where**: key export (section 4: "at most 3 times an hour per app"; section 13: "key export's errors are shown in
  the export window, not returned"); the export window's text (read in Hana's source).
- **What a partner hits**: `exportKey()` resolves once Hana's export window has its context, so the page never sees
  the limit; the window shows "Too many attempts. Wait a minute and try again." for a limit that can take up to an hour
  to lift. A user who waits a minute and tries again is refused again. The sample states the limit on its Wallet page
  instead.
- **Suggested fix**: in the export window, say "Key exports are limited to 3 an hour" and when the next one is
  possible (the API's `Retry-After`).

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
- **No published minimum.** Measured on 2026-11-06: the solver refuses inputs below about $1 (1.00 USDC refused,
  1.05 accepted; 0.0004 ETH refused, 0.00045 accepted; 6.6 XLM accepted, 5 refused). A minimum per pair in the quote
  error (or a `getMinimumInput`) would let a page say "at least X" instead of guessing.
- **Stellar `createIntent({ raw: true })` simulates.** A Stellar-source intent can't be built for an account that
  doesn't hold the input: the Soroban simulation fails, and the error message carries the whole simulation JSON (about
  80 KB) with an opaque `Error(Contract, #10)` (not enough XLM) or `#42`. The sample trims it to the contract error.
  A short message and a documented list of the asset manager's error numbers would help.
- **Stellar time bounds.** `StellarSpokeService` builds transactions with `.setTimeout(this.maxTimeoutMs)`, where
  `maxTimeoutMs` is the polling config (30000, milliseconds) and `setTimeout` takes seconds: built Stellar transactions
  stay valid for about 8 hours. Harmless for the demo; probably not intended.
- **Spam assets.** Horizon's `?asset=USDC:…` filter and wallets that match on the code alone pick up fake "USDC"
  trustlines (one account I checked had 642 of them). Sodax's own balance read matches the issuer; partners have to as
  well.
- All 18 pairs between {ETH, USDC, EURC} on Base and {XLM, USDC, EURC} on Stellar quoted at about $5, both ways.
- Constructor RPC overrides (`new Sodax({ chains: { [ChainKeys.STELLAR_MAINNET]: { sorobanRpcUrl } } })`) survive
  `config.initialize()`, which the skill docs left me unsure about.
- **`sodax.config.initialize()` does nothing in 2.2.0** (`dynamic fetch is disabled`), though the skill docs say it loads
  chain and token config from the backend. Tokens are the packaged ones; the sample's comments no longer say "live".
- **`useBackendSubmitTx` defaults on in 2.2.0** for swaps and bridges; the bridge skill doc says it defaults off.
- **`sodax.bridge.bridge()` can't be used from a click**: like `swap()`, it awaits building and simulation before signing.
  The sample builds with `createBridgeIntent({ raw: true })` and signs in the click.
- **`executed` means settled on the hub, not delivered.** `bridge()` returning, `dstChainTxHash` and status `executed` are
  all the hub, for a spoke-to-spoke bridge; the destination is a second hop with no status of its own. Easy to report
  success too early; the sample watches the destination balance.
- **The bridge's `submitTx` takes the whole `relayData`** (`{ address, payload }`), swaps' only `.payload`.
- **`getBridgeableAmount`'s `decimals` isn't necessarily the token's.** Compare at `limit.decimals`, not the token's. And
  `createBridgeIntent` doesn't check the limit, so a page has to.
- **`bridge.approve` on a Stellar source builds a `changeTrust`**, so "approve" means different things by chain; the sample
  never calls it for a Stellar source. It also can't add the destination's trustline.
- **Bridge fees**: the vault's `depositFee` and `withdrawalFee` exist, and the SDK ignores them when computing the amount.
  A published "bridge is 1:1 unless…" would help.
