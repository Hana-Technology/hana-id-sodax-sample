# SDK 0.10.0 upgrade (dry run, refreshed 2026-12-22)

A dry run of moving this repository from SDK 0.8.0 to 0.10.0 before the release. This branch has `main` (18bb871) merged
in and runs both apps on tarballs packed from Journear's `next` branch (`91f738897`) with `chore/signoff-sonic-tokens`
(`8dc71f048`, the Sonic and USDT token rows) merged on top. They are **not** the 0.10.0 release: `package.json` inside
says 0.10.0, and the files here are named `hana-id-<pkg>-0.10.0-dryrun.tgz` so they can't be mistaken for it.
Delete this file before the branch goes to `main`.

## Result

| | typecheck | tests | build |
|---|---|---|---|
| main app | pass | 34 files, 550 tests | pass |
| `examples/sodax-wallet-kit` | pass | 10 files, 148 tests | pass (needs a key in `.env.local`) |

## What changed for this repository

1. **A `4001` with no `data.reason` reads "Not signed. Try again."** (`test/errors.test.ts`), and `withoutLead` in
   `src/ui/Notice.tsx` keeps the notice from saying "Not signed." twice.
2. **The three USDT rows are on the SDK's token list**, so the SDK's part of the USDT bridge's gate is open.
   `test/usdt-bridge.test.ts` now expects that, and a new test runs the gates on what `@hana-id/core` itself says
   Journear tells each SDK version.
3. **The wallet-kit example uses the same tarballs as the main app.** `vendor/next/` and the `sdk:next` and
   `sdk:release` scripts, which would have put an older preview back, are gone.
4. Comments that said "this page is on 0.8.0" are up to date.

## What opens

- **Arbitrum**: with SDK 0.9.0 and later, once Journear's hosted side names 42161 for the app.
- **Sonic swaps and bridges, and the USDT bridge**: with SDK 0.10.0, once Journear also switches Sonic on for the
  environment. Until then Sonic is shown but can't be picked, and the USDT bridge is hidden.
- A swap that pays or receives S or wS also needs a live S price: Journear refuses it while S is on the fixed table.

## Release day

When the packages are on npm:

1. In `package.json` and `examples/sodax-wallet-kit/package.json`, replace each
   `file:…/hana-id-<pkg>-0.10.0-dryrun.tgz` with `0.10.0`.
2. `git rm -r vendor`.
3. Run `npm install` in both folders so both lockfiles take the registry's addresses and checksums. Check that no
   `file:` is left in either.
4. In both folders: `npm ci`, `npm run typecheck`, `npm test`; `npm run build` in the main app.
5. Update the text that still describes 0.8.0 and `vendor/`, then delete this file:
   - `docs/journear-sdk.md`: the note at the top, "The Journear SDK in `vendor/`" (the file list, the checksums, the two
     `vendor/next/` paragraphs, `sdk:next`), and the upgrade steps that say to replace the tarballs;
   - `docs/setup.md`: "the SDK tarballs with their checksums" (what Journear sends) and "installs the Journear SDK from
     vendor/*.tgz";
   - `docs/pages.md`: the `vendor/` line in "Layout";
   - `examples/sodax-wallet-kit/README.md`: `vendor/next/`, 0.8.0;
   - `README.md`: nothing to do.
