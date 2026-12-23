# Swaps, bridges and the mainnet demo

## The mainnet demo (steps 6 and 7)

Sodax runs on **mainnet only**: its hub is Sonic mainnet and every spoke (Base, Arbitrum, Stellar, …) is a mainnet deployment.
There is no Sodax testnet. A test app's Journear keys, on the other hand, sign for test networks only. To show a real
swap anyway, Journear runs a **sandbox-only "mainnet demo"** exception, which Journear staff turn on per test app (off by
default, and it doesn't exist in production). Under it
(`docs/integration.md` section 12):

- Journear signs on **Base (8453)** and **Stellar's public network** for that app, on **Arbitrum (42161)** for SDK 0.9.0
  and later, and on **Sonic (146)** under its own switch for SDK 0.10.0 and later; every request through Journear's
  window, never auto-approved;
- each transaction may move **at most $9.99, fee included**, valued by Journear with its own, deliberately high prices for
  ETH, XLM, USDC and EURC (not the page's price source);
- Journear's window names the network with "(mainnet)", such as "Base (mainnet)", and shows no banner, limit or balance. A
  request over the limit never opens it: the page gets an error (`mainnet_demo_over_cap`, below).

**What the page learns.** `useMainnetDemo()` (`@hana-id/react`) gives `{ demo, known }`. `demo` is `hana.mainnetDemo`:
the rules the vault announced (`evmChains`, such as `[8453, 42161]`, the Stellar passphrase, `txCapUsd: '9.99'`, `txCapUsdMicros`, the
fixed table's review and expiry dates and `prices`, the prices in force), or `null`. `known` is false until
`hana.ready` resolves, so `known && !demo` is off, and `!known` is not known yet. Balances and Sodax swap say something
only when it is off, because nothing can be signed then: "Mainnet signing is off for this app: ask Journear to turn it on."
The limit is not announced: going over it is an error after the click (below).

**Networks that aren't available yet.** With the demo on, the swap page's "From" and "To" pickers show a network the demo
doesn't name (`closedChains` in `src/sodax/mainnetDemo.ts`), but it can't be picked, and a line says so: "Sonic isn't
available yet." There is no list to update: once Journear switches the network on for your app, it can be picked. While
the demo is off or not known yet, every network can be picked, to look at quotes and the built transaction.

**Refusals** come before any window, with nothing signed, and each has its own message
(`src/sodax/mainnetDemo.ts` `refusalText`, shown by `SigningError` in `src/ui/MainnetNotices.tsx`):

| `data.reason` (code `4100` unless noted) | Meaning | What the page says |
|---|---|---|
| `mainnet_not_allowed` | The demo is off for the app, or the request names another mainnet | "Mainnet signing is off for this app. Ask Journear to turn it on.", or "Journear doesn't sign on Sonic for this app yet." |
| `mainnet_demo_over_cap` (`data.usd`, `data.capUsd`, strings such as `"$12.40"`, rounded up) | Journear values the request above the cap | "This is over the $9.99 limit per transaction.", and a "Use … instead" button with Journear's own max (or the amount scaled by Journear's value) |
| `mainnet_demo_unknown_call` on a bridge | Journear can't tell how much the request could move | "Journear can't check this bridge yet"; for USDC, choose Swap |
| `mainnet_demo_unconfirmed` (code `api_unavailable`) | The vault couldn't confirm with Journear's API that the demo is still on | "Journear couldn't check this just now. Nothing was signed. Try again in a few seconds." |
| Any other of the demo's | | "Journear refused this request. Nothing was signed.", with the reason under **Details** |

**"Max" uses Journear's own numbers.** `hana.mainnetDemo.prices` gives the prices the vault values with, so "Max"
values a swap the way Journear does (the amount at `prices.assets[sym].usdMicros`, plus the most the fee can cost in the
native asset) against `txCapUsdMicros`. It is the most that fits, fee included, with a 2%
margin for prices moving between the read and the click, and never more than the wallet can spend after gas
(`src/sodax/limits.ts` `hanaMaxAmount`). If the
vault sends no prices (`prices === null`, an older vault), "Max" is about $9 worth by Sodax's oracle, and after a refusal
the page offers the amount scaled by Journear's value (`amountUnderCap`).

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
| Sign and send a bridge | | yes |
| Journear's Sodax provider on Base Sepolia (0 ETH self-transfer) | yes (needs free [test ETH](https://docs.base.org/base-chain/tools/network-faucets)) | |

### Demo script

1. Sign in on Connect (step 1). Open Balances (step 6): both wallets show zero, and Stellar says "Not on Stellar yet."
2. Fund the wallet, **less than $10 in total**:
   - about $5 of **ETH on Base** to the EVM address (copy it from the Base card), from any wallet or exchange that
     withdraws to Base;
   - about **5 XLM** to the Stellar address. 1 XLM creates the account, each trustline locks 0.5 XLM more, and the rest
     pays fees.
3. Press **Refresh**: ETH and XLM appear with their USD values. USDC on Stellar shows "No trustline": press **Add USDC
   trustline** and approve in Journear's window (a Stellar mainnet signature, under the demo).
4. Open Sodax swap (step 7). **Base → Stellar**, pay **ETH**, receive **USDC** (or XLM). Press **Max** or type an amount;
   "you receive about" updates as you type.
5. **Swap**: the page has already built the transaction (the button says "Getting ready" meanwhile), so Journear's window
   opens in the click; approve. An ERC-20 needs **Approve** first. Over Journear's limit nothing opens: the page says so
   and offers a smaller amount.
6. **Progress** links the Base transaction (Basescan) and follows Sodax until your USDC balance on Stellar goes up. If
   Sodax can't be reached or doesn't take the hand-off, it says the transaction is already sent and keeps checking.
7. "Arrived on Stellar" shows `+…` when the USDC lands (usually a minute or two). After 15 minutes the page stops checking
   and offers "Keep watching".
8. **New swap**, switch to **Stellar → Base**, pay USDC (or XLM), receive ETH, and swap back the same way
   (stellar.expert links the Stellar transaction).

**Bridging USDC.** Try a swap first: a failed bridge has no automatic refund.

9. On Sodax swap, choose **USDC** on both sides, either direction: the switch appears, on **Bridge**. "You receive" is the
   same amount, 1:1.
10. Type an amount, or press **Max** (the most Journear's limit lets through, never more than Sodax can bridge right now).
11. From Base, Arbitrum or Sonic, press **Approve USDC** first if it shows; from Stellar there is no approval. To Stellar,
    the USDC trustline has to exist (the page offers "Add USDC trustline" when it doesn't). Sonic works both ways, to and
    from Base, Arbitrum or Stellar, once Journear switches it on; until then it can't be picked.
12. **Bridge** and approve. The page hands it to Sodax and follows it.
13. Keep watching: only the destination balance going up ends it, usually within a few minutes. **New bridge** resets.

To try it as a swap instead, press **Swap** on the switch; changing the token or the direction goes back to Bridge.

Afterwards, move what's left to a wallet you control: these keys are test custody.

### How it works

- **Quote** (`src/sodax/swap.ts` `quote`): `sodax.swaps.getQuote` for the pair and amount. Read-only, live mainnet
  prices. Below about $1 of input Sodax's solver answers `-23` "Input amount too low"; Sodax publishes no minimum, so
  the page lets the quote decide and then says "Sodax's minimum is about $1" at the amount. It shows without enough
  balance too. A failed quote is [asked again](pages.md#when-a-service-is-busy).
- **The cap** (`src/sodax/limits.ts`): Journear values every request and refuses one over its cap before any window
  (`mainnet_demo_over_cap`); the page then offers Journear's own max (or, without prices, the amount scaled by Journear's
  value). "Max" (`hanaMaxAmount`) is the most the cap lets through at Journear's prices with a 2% margin, counting the most
  the fee can cost (0.00005 ETH or 0.5 XLM, `GAS_RESERVE`), within what the wallet can spend after gas. Without prices, it
  is the least of about $9 worth (Sodax's oracle) and what the wallet can spend.
- **When it builds** (`src/pages/SodaxPage.tsx`): in the background, as soon as there is a quote (for a bridge, once the
  typing pauses) and nothing is missing, and again every 90 seconds while the page waits, so the click only signs. It
  doesn't build again in a hidden tab, or when Journear doesn't sign there. A failed build shows "Try again" and isn't
  repeated by itself.
- **A press before the wallet is there** (`src/swap/queuedPress.ts`): right after sign-in the button works at once. The
  transaction can only be built for the real address, so the click opens Journear's window (`client.prepareApproval()`,
  "Almost ready…"), the button says "Getting ready", and the page builds and goes on by itself once the wallet is there.
  Journear's prepared window can be used for 8 seconds from then, so after 6 the page closes it and asks for another
  press. It also drops the press when the form changes, the user logs out or leaves the page, the sign-in fails, or
  something has to be done first. A sign-in asks for a new price first, so no press uses an old one. An ERC-20 opens no window at this press: it needs **Approve** first.
- **After the click** (`src/swap/sent.ts`): the form is locked while Journear's window is open. The transaction's hash is
  kept outside the page and handed to Sodax at once, so it isn't lost when the user opens another page or changes account;
  the page shows it again for the wallet that sent it.
- **After a reload, or in another tab** (`src/swap/sentStore.ts`): the page keeps one small entry per open transaction in
  this site's `localStorage`, for that wallet only: what the form showed, the time, the hash, the destination balance
  before it, and, until Sodax has taken it, the data Sodax needs (public, from the transaction). No key, token or email. It
  goes when the swap arrives, is refused, or the user presses "New swap", and counts for 24 hours. What is read back is
  checked, and a broken or old entry is ignored. After a reload with Journear's window open there is no hash, so the page
  says it doesn't know if the swap went through and to check the explorer, and offers no second one until "New swap".
  If that transaction did go out, the page can't hand it to Sodax without its hash: in your own app, save the built
  `intent` and `relayData` before the click, so you can call `submitTx` with them once the hash is found on the explorer.
  With storage blocked or full, it is kept in memory only, and a reload forgets it.
- **When the network's answer is lost** (`maybeSent` in `src/hana/errors.ts`): the transaction may have gone out, so the
  page says to check the explorer first and takes Swap away until "New swap" is pressed. After an approval, "Check again"
  reads the allowance. A transaction the network refused (too little coin for the fee, or it would fail) never went out.
  "Not signed." and "Not approved." are only for a refusal (`4001` or `4100`).
- **Approval** (`checkApproval`): USDC and EURC on Base need an ERC-20 allowance for Sodax's asset manager:
  `sodax.swaps.isAllowanceValid` and, when it's short, the unsigned `sodax.swaps.approve({ raw: true })`, sent with
  Journear's provider in its own click. ETH and Stellar inputs need none.
- **Build** (`buildSwap`): `sodax.swaps.createIntent({ raw: true })` with the user's Journear address on the source chain as
  the payer and their other Journear address as the receiver. On Base it is a call to Sodax's asset manager; on Stellar a
  simulated, assembled Soroban transaction (which needs the account to hold the input, and pins its sequence number).
- **Whose swap** (`checkBuiltFor`, `src/sodax/owner.ts`): a built swap belongs to the wallets it was built for. Signing
  in or out, switching account or leaving the preview throws it away, and right before the signature the click checks
  the transaction's sender and the intent's encoded source and destination (`encodeAddress`) against the signed-in
  Journear addresses; on any mismatch it signs nothing, says so ("Try again.") and builds again.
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
chain, so EURC pairs are swap-only (`src/sodax/tokens.ts` `isBridgePair`, with `sodax.bridge.isBridgeable` deciding).

- **Mode** (`src/swap/flow.ts`): a Bridge/Swap switch appears only for USDC ⇄ USDC, on Bridge by default. The user's choice
  lasts as long as the pair; another token or the opposite direction goes back to the default, and every other pair is
  forced to Swap, but a USDT bridge, which has no swap (`hasFlowChoice`). The mode is part of the key that throws away a
  built transaction.
- **Amount and limit** (`src/sodax/limits.ts`): `bridgeOutput` is the 1:1 result (7 → 6 decimals rounds down). `bridgeLimit`
  (`src/sodax/bridge.ts`) reads `sodax.bridge.getBridgeableAmount`, once per pair and again when building, and
  `withinBridgeLimit` compares in the limit's own `decimals`. No limit read, no build.
- **Approval** (`checkBridgeApproval`): USDC on Base or Arbitrum gets the same ERC-20 approval flow as swaps, to Sodax's
  asset manager on that chain (an earlier swap's allowance counts). USDC on Sonic is approved for the user's own router wallet (`sodax.bridge.isAllowanceValid`, then
  the approval, then the build; see Sonic below). A Stellar source needs none, and `sodax.bridge.approve` is never called for one: it would build a
  trustline. Bridging to Stellar keeps the swap's trustline blocker.
- **Build** (`buildBridge`): `sodax.bridge.createBridgeIntent({ raw: true })`, before the click.
- **Whose bridge** (`checkBridgeBuiltFor`, `src/sodax/owner.ts`): there is no intent, so the click checks `tx.from`, decodes
  the recipient from the last hub call in `relayData.payload`, and checks the signed transaction carries that payload.
- **Sign** (`sendSwap`): the same providers as a swap, in the click. `sodax.bridge.bridge()` would await first and open
  Journear's window outside the click.
- **Deliver** (`submitBridge`, `bridgeStatus`): `sodax.api.bridge.submitTx`, with the whole `relayData` (swaps send only
  `.payload`), falling back to `relayTxAndWaitPacket`. `src/swap/tracker.ts` then polls `sodax.bridge.getDetailedStatus`
  and the destination balance. Polling respects the page's Sodax pause (`src/sodax/cooldown.ts`). Sodax's `executed` means
  **settled on the hub only**; the balance going up is what says it arrived.

**If a bridge fails, there is no automatic refund.** Swaps return the input if the intent expires unfilled; a bridge that
fails after it is sent can stay on Sodax's hub until someone moves it. The page says so only when one fails, and sends the
user to Journear support: reach the funds with the wallet's
key (Wallet page, "Export private key") or through Journear support with the Support ID and the transaction link. Journear's demo
cap still applies per transaction, so that is the most one bridge can put at risk here. (Sodax's `sodax.recovery` signs a
message Journear's mainnet demo can't value, so under the demo the key export is the way.)

### Sonic (146)

Sonic, Sodax's hub, is a network of its own on the page: swaps of S, wS, USDC, USDT and WETH from and to Base
and Stellar, and the USDC bridge both ways. Sonic ⇄ Solana and Sonic ⇄ Sui are left out.

- **Config** (`src/hana/config.ts`): `evm.chains` gains `{ id: 146, rpcUrl }` (Sonic Labs' public RPC unless
  `VITE_SONIC_RPC` is set); Sodax reads Sonic through the same RPC (`src/sodax/sodax.ts`), and Journear signs on it
  through `sonicMainnetProvider` (`src/sodax/providers.ts`). Journear signs there only when its demo names 146, which it
  tells SDK 0.10.0 and later only; until then Sonic can't be picked on the swap page
  ([Networks that aren't available yet](#the-mainnet-demo-steps-6-and-7)).
- **Approval** (`checkApproval`, `src/sodax/swap.ts`): an ERC-20 from Sonic is checked with `sodax.swaps.isAllowanceValid`
  (the source part, `isSourceAllowanceValid`, is private in `@sodax/sdk` 2.4.0), then built with
  `sodax.swaps.buildApproveTxs`, the raw form of `swaps.approve` that can carry a **reset**: `approve(spender, 0)` first,
  mined before the new `approve`, when the token won't change one non-zero allowance into another. The spender is the
  Intents contract on Sonic. S needs no approval. With a reset the page says Journear asks twice, and `sendApproval` sends
  both in order.
- **No partner fee, a 10-minute deadline, no padded gas**: no `swaps.partnerFee` or `bridge.partnerFee` is configured in the
  Sodax options and no `extras.partnerFee` is passed; the deadline is 600 s from the build; nothing sets a gas limit (Sonic charges 10% of the gas a
  transaction leaves unused), so Journear's provider fills it from `eth_estimateGas`, unpadded.
- **A swap to Sonic** pays the user's own EVM address on Sonic straight from the solver's fill, so the fill is the
  delivery (`deliveryTx`): there is no packet to wait for.
- **Bridge** (`src/sodax/bridge.ts`), USDC both ways, not yet confirmed live:
  - *To Sonic*: today's deposit from Base or Stellar. The hub's last call is a plain `transfer(to, amount)` on Sonic's
    USDC, and the click checks `to` is the user's EVM address (`src/sodax/owner.ts` `bridgeRecipient`).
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
  (`postExecution`).
- **Balances and links**: the Sonic card reads S and each ERC-20's `balanceOf` for the user's EVM address
  (`src/balances/base.ts` `readEvmBalances`); transactions link to SonicScan. "Max" keeps 2 S back for gas.
- **Pickers**: with more than two networks the source and destination pickers replace the two-way switch, labelled "From" and "To" (`PICKER_LABELS`).

Not confirmed live: Journear's vault signing on 146 (its Sonic switch-on), the
bridge both ways, the router's `route` and the reset against real chains, the Sonic fallback after a backend miss, and
the timing of a Sonic payout.

### Arbitrum (42161)

Arbitrum is wired everywhere Base is, as Journear's demo treats it ("Arbitrum signs exactly as Base does"): ETH and Circle's USDC (no EURC there).

| Route | Journear's rule (its own tests in brackets) |
|---|---|
| Swaps Arbitrum ⇄ Base, Arbitrum ⇄ Stellar | Arbitrum signs as Base, under the same cap and checks, its deposits bound to the user's own hub wallet under relay 23 (`mainnet-demo-arbitrum.test.ts`: the SDK's Arbitrum swaps, "a Base swap to Arbitrum and a Stellar swap to Arbitrum") |
| Swaps Arbitrum ⇄ Sonic | Under Sonic's switch: payouts on Sonic from Base, Arbitrum and Stellar; a swap from Sonic paying out on Arbitrum (`mainnet-demo-sonic.test.ts`, `sodax-sonic-payout.test.ts`) |
| USDC bridge Arbitrum ⇄ Base, Arbitrum ⇄ Stellar | "The USDC bridge between any two of Base, Arbitrum and Stellar" (`mainnet-demo-arbitrum.test.ts`) |
| USDC bridge Arbitrum ⇄ Sonic | Under Sonic's switch: a deposit on Arbitrum to the user on Sonic; from Sonic, the approval of the user's own router wallet, then `route` (`mainnet-demo-sonic-bridge.test.ts`) |
| USDT bridge Arbitrum ⇄ Base, Arbitrum ⇄ Sonic | [The USDT bridge](#the-usdt-bridge), below |

Arbitrum ⇄ Solana and Arbitrum ⇄ Sui are left out (Journear signs Arbitrum → Solana or Sui payouts, but nothing new is
added for Solana and Sui while they are paused).

- **Config**: `evm.chains` gains `{ id: 42161, rpcUrl }` (`https://arb1.arbitrum.io/rpc`, the RPC in Sodax's own
  config, unless `VITE_ARBITRUM_RPC` is set); Sodax reads Arbitrum through the same RPC, and Journear signs through `arbitrumMainnetProvider`.
- **The SDK**: Journear names 42161 in `hana.mainnetDemo.evmChains` only to SDK 0.9.0 and later. When the demo doesn't
  name it, Arbitrum can't be picked on the swap page, the same as Sonic.
- **Approval**: USDC on Arbitrum is approved to Sodax's asset manager on Arbitrum (read from Sodax's config for that chain,
  not Base's). ETH needs none. "Max" keeps 0.00005 ETH back for gas, as on Base.
- **Balances and links**: an Arbitrum card (ETH, USDC, USDT by `balanceOf`), Arbiscan links.

### The USDT bridge

USDT moves through Sodax's USDT vault between Base, Arbitrum and Sonic, every way round, one move per request.
Base's and Arbitrum's USDT are bridge-only in Journear's demo: no swap pays or receives them (`bridgeOnly` in
`src/sodax/tokens.ts`), so a USDT ⇄ USDT pair is always a bridge with no Bridge/Swap switch. Sonic's USDT still swaps.

**How it turns on, by itself.** The six USDT rows in `src/sodax/routes.ts` wait for one gate, `USDT_GATE`. The page opens
it only when `usdtBridgeOpen` (`src/sodax/mainnetDemo.ts`) reads all of these from the SDK at runtime:

1. **Journear lists all three USDT tokens**: Sonic's, Base's and Arbitrum's are on the SDK's token list (`knownToken`
   from `@hana-id/core`), as they are from SDK 0.10.0 on.
2. **The demo names Base, Arbitrum and Sonic** in `hana.mainnetDemo.evmChains` (the USDT bridge is read only under Sonic's
   switch, SDK 0.10.0 and later).
3. **The demo prices USDT**: `hana.mainnetDemo.prices.assets.USDT` (SDK 0.10.0 and later).

Until then the USDT tokens on Base and Arbitrum are never in the "You pay" or "You receive" lists, so the bridge is never
shown and then refused. When Journear's demo names the chains and prices USDT, the option appears with no code change
here. If the gate closes again while a USDT pair is picked, the form goes back to its
start. Journear's vault has the last word either way.

### What hasn't been confirmed live

The bridge was built against the packaged SDK, its types and unit tests, without calling Sodax. These can only be
confirmed on the real network:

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
   `submitTx` and status after. There is no $9.99 limit; show your own limits, fees (Sodax partner fees) and slippage.
4. Handle Stellar's onboarding: account activation (Sodax offers sponsored activation, `sodax.sponsoring`) and
   trustlines before the first non-XLM delivery.
5. Show the Support ID and the error details as this sample does; Sodax's intent hash and transaction links help both
   support teams.

## Tokens

Each chain's gas token plus Circle's USDC and EURC (no EURC on Arbitrum; on Sonic, wS, USDT and WETH too; and USDT on Base
and Arbitrum, for the USDT bridge only): Sodax lists them all as swap tokens
(`sodax.config.getSupportedSwapTokensByChainId`), and quotes route for every pair under $10. Sodax lists more (weETH,
cbBTC, SODA, bnUSD, …); this sample keeps to the most familiar ones. `src/sodax/tokens.ts` holds them, and the swap page
compares them with the config packaged in `@sodax/sdk` (`checkAgainstSodax`) and disables any token that disagrees.

| Token | Chain | Address / issuer | Verified against |
|---|---|---|---|
| ETH | Base | native | Base's gas token; Sodax uses `0x000…000` |
| USDC | Base | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` (6 decimals) | [Circle: USDC contract addresses](https://developers.circle.com/stablecoins/usdc-contract-addresses), on-chain `symbol()`/`decimals()`, Sodax config |
| EURC | Base | `0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42` (6 decimals) | [Circle: EURC contract addresses](https://developers.circle.com/stablecoins/eurc-contract-addresses), on-chain, Sodax config |
| USDT | Base | `0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2` (6 decimals; bridge only) | Journear's token list, Sodax config |
| ETH | Arbitrum | native; Sodax uses `0x000…000` | Arbitrum's gas token |
| USDC | Arbitrum | `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` (6 decimals) | Circle's USDC list, Journear's token list and `MAINNET_DEMO`, Sodax config |
| USDT | Arbitrum | `0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9` (6 decimals; bridge only; the contract calls itself "USD₮0") | Journear's token list, Sodax config |
| XLM | Stellar | native; Sodax uses its asset contract `CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA` | Stellar's gas token; contract id computed from the native asset on pubnet |
| USDC | Stellar | issuer `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`; asset contract `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75` | Circle's USDC list, the issuer's [stellar.toml](https://www.centre.io/.well-known/stellar.toml), contract id computed from `USDC:GA5Z…` on pubnet, Sodax config |
| EURC | Stellar | issuer `GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2`; asset contract `CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV` | Circle's EURC list, [circle.com stellar.toml](https://www.circle.com/.well-known/stellar.toml), contract id computed, Sodax config |
| S | Sonic | native; Sodax uses `0x000…000` (18 decimals) | Sonic's gas token |
| wS | Sonic | `0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38` (18 decimals; priced as S) | Sodax config; on-chain `decimals()` |
| USDC | Sonic | `0x29219dd400f2Bf60E5a23d13Be72B486D4038894` (6 decimals) | Circle's USDC list, Sodax config, on-chain |
| USDT | Sonic | `0x6047828dc181963ba44974801FF68e538dA5eaF9` (6 decimals) | Sodax config, on-chain. Who issues it on Sonic isn't established |
| WETH | Sonic | `0x50c42dEAcD8Fc9773493ED674b675bE577f2634b` (18 decimals; priced as ETH) | Sodax config, on-chain. A bridged token, not a wrapper anyone can unwrap on Sonic |

All Stellar amounts are 7 decimals. Only the right issuer counts: anyone can issue a Stellar asset called "USDC", and
the balance reader matches the issuer exactly.

## Prices

USD values come from **Sodax's own price oracle** (`sodax.backendApi.getOracleCandles`, the latest one-minute close,
cached by Sodax for about 10 seconds and by the page for 30). They are labelled approximate everywhere: they drive the
display, the swap page's USD estimates and, when the vault sends no prices, "Max" (about $9 worth). Journear values each
request with its own prices; what a swap returns is the solver's quote.
