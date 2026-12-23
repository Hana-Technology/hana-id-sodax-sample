# Set-up in detail

The short way is in the [README](../README.md). This page has the rest: how to get a key, every setting, every command.

## Prerequisites

- Node 22.12 or later and npm.
- Chrome, Edge, Firefox or Safari (recent versions), with pop-ups allowed for `http://localhost:5173`.
- A Journear test app on `sandbox-dev` (Journear creates it for you, below) whose allowed origins include
  `http://localhost:5173`.
- An email address you can read: each sign-in sends a 6-digit code.

## Get a publishable key

**Journear sets everything up**: your app, its web addresses and its email sign-in. You don't need an account anywhere.

1. **Send Journear:**
   - the **app name** your users will read ("Signing in to {name}");
   - every **web address** the app runs on, exactly: scheme, host and port, no path. This sample's is
     `http://localhost:5173`;
   - a **security contact**: an email address that hears about every change to your app.
2. **You get back** a filled-in settings file for this folder. It holds:
   - your **publishable key**, `pk_test_…`: public by design, it ships in your page;
   - your **app ID**, `app_…`: your backend checks identity tokens against it.
3. **To change something later** (a web address, the name, a new key), ask Journear. A new web address starts working
   within a few minutes; Journear emails your security contact first. Removing one works at once and signs out the
   users who signed in there.

Journear's partner guide is `docs/integration.md`: section 5 covers web addresses, and section 15 the identity token's
issuer and key thumbprints.

The page only works on an allowed origin. On any other origin Journear's vault stays silent, and after about 3 seconds
the Connect page shows `vault_unavailable` with reason `no_answer` (its `data.origin` names the page's origin).
That is also why the dev server refuses to start on another port (`strictPort`): if something else holds 5173, free
the port rather than letting Vite pick 5174.

## Install and run

The [README](../README.md) has the two usual ways, `npm run setup` then `npm start`. What they do:

- **`npm run setup`** checks Node and npm. With a filled-in `.env.local` in the folder it checks the values, installs, and
  never changes the file or prints what is in it. With `--key` and `--app` it writes the file for you first, and
  refuses to replace one unless you add `--force`.
- **`npm start`** checks that ports 5173 (the page) and 8787 (the backend) are free, then runs both. If a port is
  taken it stops and names it; it never stops the other program.

By hand:

```sh
cp .env.example .env.local      # then put your pk_test_ key (and app id) in it, or use the .env.local Journear sent
npm install                     # installs everything, the Journear SDK included
npm run dev                     # http://localhost:5173
npm run server                  # second terminal: the identity token backend on 127.0.0.1:8787
```

Other commands:

```sh
npm run typecheck               # page, server and tests
npm test                        # unit tests (no network): config, errors, which failures read as "busy" and
                                # which limits have their own message, Support ID,
                                # token decoding, the backend, the page with and without a backend (VITE_HAS_BACKEND),
                                # amount formatting, "Max" (Journear's prices) and over-cap helpers, the token list,
                                # Horizon parsing, the route table and the network pickers, Arbitrum (balances,
                                # swaps from it, the USDC bridge to and from Sonic with the router-wallet approval),
                                # the USDT bridge's gate (shown only when Journear's listing has it) and its hub calls,
                                # the Sodax page's form rendered with the gate open and shut (a closed pair resets),
                                # and with networks Journear's demo doesn't sign on (shown, not pickable),
                                # setup (new and existing .env.local) and the port check,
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
| `VITE_HANA_ENVIRONMENT` | page | `sandbox-dev` (NEAR testnet), the environment this sample uses (`HANA_ENVIRONMENTS` lists what the SDK ships: `sandbox-dev` only) |
| `VITE_BASE_SEPOLIA_RPC` | page | Optional: your own Base Sepolia RPC (default `https://sepolia.base.org`) |
| `VITE_BASE_RPC` | page | Optional: your own Base mainnet RPC (default `https://mainnet.base.org`) |
| `VITE_ARBITRUM_RPC` | page | Optional: your own Arbitrum One RPC (default `https://arb1.arbitrum.io/rpc`, Offchain Labs' public one, as in Sodax's config) |
| `VITE_SONIC_RPC` | page | Optional: your own Sonic mainnet RPC (default `https://rpc.soniclabs.com`) |
| `VITE_STELLAR_HORIZON` | page | Optional: your own Stellar mainnet Horizon (default `https://horizon.stellar.org`) |
| `VITE_STELLAR_SOROBAN_RPC` | page | Optional: your own Stellar mainnet Soroban RPC (default `https://rpc.ankr.com/stellar_soroban`, the one Sodax's config uses) |
| `VITE_SOLANA_RPC` | page | Optional: your own Solana mainnet RPC (default `https://solana-rpc.publicnode.com`). For the Solana balance reader, which no page shows yet |
| `VITE_SUI_GRAPHQL` | page | Optional: your own Sui mainnet GraphQL service (default `https://graphql.mainnet.sui.io/graphql`). For the Sui balance reader, which no page shows yet |
| `VITE_NEAR_RPC` | page | Optional: your own NEAR testnet RPC (default `https://test.rpc.fastnear.com`; `https://rpc.testnet.near.org` stays as fallback). The NEAR step reads the user's key and the guestbook there |
| `VITE_NEAR_GUESTBOOK` | page | Optional: the guestbook the NEAR step writes to (default `hana-id-guestbook-dev1.testnet`, Journear's on sandbox-dev). Must be a `.testnet` account, else the step writes nothing; Journear's relayer pays only for the contracts Journear allows |
| `VITE_HAS_BACKEND` | page | Optional: `true` or `false`, whether the backend (`npm run server`) answers at `/api`. Default: on under `npm run dev`, off in a production build (below) |
| `HANA_APP_ID` | server | Your `app_…` id. It is the token's `aud`, not the publishable key |
| `HANA_IDENTITY_ISSUER` | server | `https://hana-id-api-sandbox-dev.tingtc.workers.dev/v1/identity` on sandbox-dev |
| `HANA_IDENTITY_PINS` | server | Required: the only signing keys the backend accepts. Keep the line from `.env.example`. When Journear changes its keys, take the new ones from the guide's section 15. `jwks-only` switches this check off: not for anything of value |

The public mainnet endpoints are rate-limited and fine for a demo. For anything busier, use your own RPC provider: the
`VITE_…_RPC` variables above. The balances, Sodax's transaction building (`new Sodax({ chains: … })`) and Journear's Sodax
providers all read the same nodes.

### A build with no backend

`npm run build` makes static files, and a static host has nothing behind `/api`. So in a production build the Identity
token page (step 4) replaces "Send to backend" with a note: "This hosted demo has no backend, so there is nothing here
to send the token to. The README shows how to verify it on a server…". Getting and decoding the token, email sharing
and the server code beside the step stay. To verify a token on a server, run the sample locally (`npm run dev` and
`npm run server`), or lift `server/verify.ts` into your own backend (`docs/integration.md` section 15). It refuses to start without
your app ID, the issuer and the pins.

`VITE_HAS_BACKEND` overrides the default either way (`src/identity/backend.ts` `hasBackend`): build with
`VITE_HAS_BACKEND=true` if your host does route `/api` to the backend (or to try the build with `npm run preview`, which
uses the dev proxy), and set `VITE_HAS_BACKEND=false` to see the hosted page under `npm run dev`. It is read at build
time: restart or rebuild after changing it.
