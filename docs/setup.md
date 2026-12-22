# Set-up in detail

The short way is in the [README](../README.md). This page has the rest: how to get a key, every setting, every command.

## Prerequisites

- Node 22.12 or later and npm.
- Chrome, Edge, Firefox or Safari (recent versions), with pop-ups allowed for `http://localhost:5173`.
- A Journear test app on `sandbox-dev` (Journear creates it for you, below) whose allowed origins include
  `http://localhost:5173`.
- A Google account Journear has added as a test user of its shared Google login (below), or email login turned on for the
  app.

## Get a publishable key

Journear's partner guide is `docs/integration.md` (Journear sends it with the SDK): section 1 covers this, section 5 the
origins and section 6 the Google client. **Journear creates your organisation, registers your scope on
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
   - the SDK tarballs with their checksums ([The Journear SDK](journear-sdk.md)) and the partner guide.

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

The [README](../README.md) has the two usual ways, `npm run setup` then `npm start`. What they do:

- **`npm run setup`** checks Node and npm. With a filled-in `.env.local` in the folder it checks the values, installs, and
  never changes the file or prints what is in it. With `--key` and `--app` it writes the file for you first, and
  refuses to replace one unless you add `--force`.
- **`npm start`** checks that ports 5173 (the page) and 8787 (the backend) are free, then runs both. If a port is
  taken it stops and names it; it never stops the other program.

By hand:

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
| `HANA_IDENTITY_PINS` | server | Optional, comma-separated key thumbprints |

The public mainnet endpoints are rate-limited and fine for a demo. For anything busier, use your own RPC provider: the
`VITE_…_RPC` variables above. The balances, Sodax's transaction building (`new Sodax({ chains: … })`) and Journear's Sodax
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
