# SDK 0.10.0 upgrade (dry run, 2026-12-21)

A dry run of moving this app from SDK 0.8.0 to 0.10.0, done before the release with tarballs packed from Journear's
`next` branch at commit `95349dd6` (already versioned 0.10.0). This branch holds only the code the upgrade needs; it
does not move `package.json`, `package-lock.json` or `vendor/`. Those come with the real release tarballs (steps
below). Until then this branch's `test/errors.test.ts` fails on 0.8.0, by design.

## Result on the dry-run tarballs

- `npm run typecheck`: passes with no code change.
- `npm test`: one test failed before the change below; after it, 29 files, 458 tests pass.
- `npm run build`: passes.
- Sonic paths (bridge form, swap flow, `src/hana/mainnetDemo.ts`): compile, and their tests pass with no change
  (`sonic`, `sonic-sodax-config`, `sonic-bridge-owner`, `bridge`, `mainnet-demo`, `routes`, `chain-pickers`,
  `tracker`, `handoff`, `owner`).

## What changed for this app

0.8.0 to 0.10.0 covers two releases (0.9.0 and 0.10.0, the partner guide's release notes).

1. **A `4001` with no `data.reason` now reads "Not signed. Try again."** (0.10.0). It used to say "You rejected this in
   Journear Passport, or closed it. Nothing was approved.", which `'rejected'`, `'window_closed'` and `'timed_out'`
   keep.
   - `test/errors.test.ts`: the no-reason case expects the new line, and two new cases (`rejected`,
     `window_closed`) keep the old one.
   - `src/ui/Notice.tsx`: the error notice's title is "Not signed." on the signing pages, so the new line would have
     read "**Not signed.** Not signed. Try again.". `withoutLead` drops a hint's opening words when they repeat the
     title, so it reads "**Not signed.** Try again.". There is a test in `test/errors.test.ts`.
2. Nothing else. The sample doesn't use the names 0.10.0 removed from `@hana-id/core/decode` (`SODAX_PAYOUT_*`,
   `SodaxPayout*`, `SodaxUsdcVaultPayoutMember`). It doesn't list the networks the Solana or Sui calls take, and it
   doesn't type `hana.addresses` or `exportKey()` chains exhaustively. 0.9.0's `data.reason` and 0.10.0's extra prices
   (`SOL`, `SUI`, `S`, `USDT`) and Sonic in `hana.mainnetDemo.evmChains` are read at runtime by the code already
   there (`src/swap/limits.ts`, `src/hana/mainnetDemo.ts`).

`examples/sodax-wallet-kit` is not part of this upgrade: it stays on the `vendor/next/` preview tarballs.

## Vendoring the real release

Do this once Journear tags `sdk-v0.10.0`, in this branch's worktree.

1. Copy the four release tarballs and their `SHA256SUMS` into `vendor/`, then check them:
   `(cd vendor && shasum -a 256 -c SHA256SUMS)`.
2. Remove the 0.8.0 tarballs: `git rm vendor/hana-id-{core,web,react,sodax}-0.8.0.tgz`.
3. In `package.json`, point the four `@hana-id/*` dependencies at
   `file:vendor/hana-id-<pkg>-0.10.0.tgz`.
4. `npm install`, then `rm -rf node_modules/.vite`.
5. `npm run typecheck && npm test && npm run build`. All three must pass (458 tests in the dry run).
6. Update the README: "The Journear SDK in `vendor/`" (file names, version, tag, commit, checksums, and what 0.10.0
   changed: the two items above). Also update the `vendor/next/` paragraph, whose "the 0.10.0 vendoring will take up"
   line this upgrade settles, and the environments line (`HANA_ENVIRONMENTS` in SDK 0.10.0).
7. Commit `package.json`, `package-lock.json`, `vendor/` and the README together, then merge into `main`.
