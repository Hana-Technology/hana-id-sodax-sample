// The Journear SDK tarballs in vendor/ and vendor/next/ match their SHA256SUMS, and both apps install the preview's
// files (README, "The Journear SDK in `vendor/`"). A tarball replaced without new sums, or sums for files that aren't
// there, fails here before anyone installs it.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const PACKAGES = ['core', 'web', 'react', 'sodax'] as const;

function sums(dir: string): Map<string, string> {
  const lines = readFileSync(join(ROOT, dir, 'SHA256SUMS'), 'utf8').trim().split('\n');
  return new Map(
    lines.map((line) => {
      const m = /^([0-9a-f]{64}) {2}(\S+\.tgz)$/.exec(line);
      if (!m) throw new Error(`${dir}/SHA256SUMS: not a "<sha256>  <file>" line: ${line}`);
      return [m[2]!, m[1]!];
    }),
  );
}

const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

const hanaDeps = (pkg: string) =>
  Object.entries((JSON.parse(readFileSync(join(ROOT, pkg), 'utf8')) as { dependencies: Record<string, string> }).dependencies).filter(([name]) =>
    name.startsWith('@hana-id/'),
  );

describe.each(['vendor', 'vendor/next'])('%s', (dir) => {
  it('every tarball is listed in SHA256SUMS, and every listed one is there with that hash', () => {
    const listed = sums(dir);
    const files = readdirSync(join(ROOT, dir)).filter((f) => f.endsWith('.tgz'));
    expect([...listed.keys()].sort()).toEqual(files.sort());
    for (const [file, hash] of listed) expect(sha256(join(ROOT, dir, file)), file).toBe(hash);
  });
});

describe('both apps install the preview in vendor/next/', () => {
  const next = sums('vendor/next');

  it('it holds the four packages at one version', () => {
    const versions = new Set([...next.keys()].map((f) => /^hana-id-[a-z]+-(.+)\.tgz$/.exec(f)?.[1]));
    expect(versions.size).toBe(1);
    expect([...next.keys()].map((f) => /^hana-id-([a-z]+)-/.exec(f)?.[1]).sort()).toEqual([...PACKAGES].sort());
  });

  it.each([
    ['the main app', 'package.json', 'file:vendor/next/', PACKAGES],
    ['the wallet-kit example', 'examples/sodax-wallet-kit/package.json', 'file:../../vendor/next/', ['core', 'web', 'sodax']],
  ] as const)('%s', (_, pkg, prefix, expected) => {
    const deps = hanaDeps(pkg);
    expect(deps.map(([name]) => name.slice('@hana-id/'.length)).sort()).toEqual([...expected].sort());
    for (const [name, spec] of deps) {
      expect(spec.startsWith(prefix), `${name}: ${spec}`).toBe(true);
      expect(next.has(spec.slice(prefix.length)), `${name}: ${spec}`).toBe(true);
    }
  });
});
