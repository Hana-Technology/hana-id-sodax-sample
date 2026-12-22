# Journear Passport × Sodax sample

Your users sign in with their email and get a wallet: no extension, no seed phrase. This small web app shows how to add
**Journear Passport** to your own app and swap with the **Sodax SDK** from that wallet. It is Vite, React 19 and
TypeScript, on plain npm.

## Run it

You need Node 22.12 or newer (`nvm use`), npm (not pnpm or yarn), and the settings Journear sent you.

**If you got a filled-in settings file**, save it as `.env.local` in this folder, then:

```sh
npm run setup     # checks your settings and installs
npm start         # Ctrl-C stops it
```

**If you got a key and an app ID:**

```sh
npm run setup -- --key pk_test_… --app app_…
npm start
```

Open **http://localhost:5173**. Use exactly this address: `127.0.0.1` or another port won't work. Install warnings are
expected.

No settings yet? [Get a publishable key](docs/setup.md#get-a-publishable-key).

## What to try

On test networks, free:

1. **Connect**: press **Sign in**, then type your email address and the 6-digit code.
2. **Wallet**: your addresses and your Support ID.
3. **Sign**: sign a message in Journear's window. To broadcast the test transaction too, get free
   [test ETH](https://docs.base.org/base-chain/tools/network-faucets) first.
4. **Identity token**: check on a server who signed in ([how](docs/setup.md#install-and-run), `server/`).
5. **NEAR**: write in the guestbook. You need no NEAR.

With real money, once Journear has turned its mainnet demo on for your app:

6. **Balances**: see what the wallet holds.
7. **Sodax swap**: swap between networks, or move USDC 1:1.

> **Real money can be lost here.** These wallets use test keys that can be reset. Keep less than $10 in one, and move it
> out when you finish. Each transaction can be at most $9.99, fee included. Try swaps before bridges: a failed bridge has
> no automatic refund.

[The demo script](docs/swaps.md#demo-script) takes you through a swap and a bridge.

## Build your own app from it

Every page has the code that runs it (on Balances and Sodax swap, under **For developers**), and these folders are made to be copied:

| Copy | What |
|---|---|
| `src/hana/` | Journear Passport: sign-in, signing, errors, NEAR |
| `src/sodax/` and `src/hana/` | Sodax: quotes, swaps, bridges |
| `src/identity/` | The page's part of the identity token |
| `server/` | The server code that checks it |

They need only the npm packages they import. Load `src/sodax/polyfills.ts` before `@sodax/sdk`.

`npm run typecheck`, `npm test` and `npm run build` check your changes.

**For Sodax's own developers:** [`examples/sodax-wallet-kit/`](examples/sodax-wallet-kit/) offers Journear Passport as one
more wallet in Sodax's wallet kit. It uses the same address, so run one of the two at a time.

## If something is wrong

| You see | Do |
|---|---|
| "Port 5173 is already in use" | Stop the other program, then `npm start` again |
| "Journear couldn't start on this page" | Check the address is `http://localhost:5173` |
| The code doesn't arrive | Look in the spam folder, then press **Resend code** |
| No window opens | Allow pop-ups for `http://localhost:5173` |
| "The demo is busy right now" | Wait a few minutes |
| "Sodax isn't answering right now" | Wait a minute. If it still shows, press **Try again** |

Still stuck? Open **Details** on the error, press **Copy details for support** and send it to Journear with your Support ID. Never send a
private key or a sign-in code.

## Read more

- [Set-up in detail](docs/setup.md): getting a key, every setting, building without a backend
- [The pages, step by step](docs/pages.md): errors, NEAR, email sharing, layout
- [Swaps, bridges and the mainnet demo](docs/swaps.md): how they work, limits, tokens, going live
- [The Journear SDK](docs/journear-sdk.md): versions, upgrades, dependency warnings

Journear Passport was called Hana ID. The packages and settings keep that name: `@hana-id/*`, `createHana`, `HANA_*`.
