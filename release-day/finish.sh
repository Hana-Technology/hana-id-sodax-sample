#!/bin/bash
# Moves both apps to the Journear SDK 0.10.0 from npm, checks them, and commits. Run it once 0.10.0 is on npm:
#   bash release-day/finish.sh
# It never pushes. The commit also removes vendor/, the upgrade note and this folder.
set -euo pipefail

# Another registry is only for trying this script out.
REGISTRY="${SDK_REGISTRY:-https://registry.npmjs.org}"
VERSION=0.10.0
EXAMPLE=examples/sodax-wallet-kit
npm_() { npm "--@hana-id:registry=$REGISTRY" "$@"; }
stop() { echo "Stopped: $*" >&2; exit 1; }

# In a function, so bash has read the whole file before the file is removed.
main() {
  cd "$(dirname "$0")/.."
  [ "$(git branch --show-current)" != main ] || stop "run this on the release branch, not on main."
  [ -z "$(git status --porcelain)" ] || stop "commit or remove your own changes first."
  for p in core web react sodax; do
    [ "$(npm_ view "@hana-id/$p@$VERSION" version 2>/dev/null)" = "$VERSION" ] || stop "@hana-id/$p $VERSION isn't on npm yet."
  done

  trap 'echo "Not finished, nothing committed. To start over: git reset --hard" >&2' ERR
  git apply --index release-day/change.patch
  git rm -rq vendor release-day docs/sdk-0.10.0-upgrade.md

  # The lockfiles name the vendor/ files, whose version is 0.10.0 too, so npm would keep them. Take those entries out
  # first; npm install then writes the registry's, and the check below makes sure.
  node - package-lock.json "$EXAMPLE/package-lock.json" <<'JS'
const fs = require('node:fs');
for (const file of process.argv.slice(2)) {
  const lock = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const path of Object.keys(lock.packages)) if (path.includes('node_modules/@hana-id/')) delete lock.packages[path];
  fs.writeFileSync(file, `${JSON.stringify(lock, null, 2)}\n`);
}
JS
  npm_ install
  (cd "$EXAMPLE" && npm_ install)
  node - "$VERSION" "$REGISTRY" package-lock.json "$EXAMPLE/package-lock.json" <<'JS'
const [version, registry, ...files] = process.argv.slice(2);
for (const file of files) {
  const text = require('node:fs').readFileSync(file, 'utf8');
  if (text.includes('file:')) throw new Error(`${file} still has a file: address`);
  const sdk = Object.entries(JSON.parse(text).packages).filter(([path]) => path.includes('node_modules/@hana-id/'));
  if (sdk.length !== (file === 'package-lock.json' ? 4 : 3)) throw new Error(`${file}: ${sdk.length} @hana-id packages`);
  for (const [path, p] of sdk)
    if (p.version !== version || !p.resolved?.startsWith(`${registry}/`) || !p.integrity) throw new Error(`${file}: ${path} is ${p.version} from ${p.resolved}`);
}
JS

  npm_ ci
  npm run typecheck
  npm test
  npm run build
  # The example's build wants a key; a made-up one is enough to check it.
  (cd "$EXAMPLE" && npm_ ci && npm run typecheck && npm test &&
    PARTNER_PUBLISHABLE_KEY="${PARTNER_PUBLISHABLE_KEY:-pk_test_1111222233334444}" VITE_HANA_ENV=sandbox-dev npm run build)

  git add -A
  git commit -qm "chore(sdk): the Journear SDK 0.10.0 from npm; vendor/ is gone"
  trap - ERR
  git --no-pager show --stat --format='%h %s' HEAD
  echo "Done. Next: git push origin HEAD"
  exit 0
}
main "$@"
