// The README's "Build your own app from it" table says which folders to copy together. Copied, they must work without
// the rest of this repository: a file in them imports only from them, from npm packages in package.json, or from Node.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string) => readFileSync(join(root, path), 'utf8');

/** The table's rows: the folders of its first column. */
const rows = read('README.md')
  .split('## Build your own app from it')[1]!
  .split('\n## ')[0]!
  .split('\n')
  .filter((line) => line.startsWith('| `'))
  .map((line) => [...line.split('|')[1]!.matchAll(/`([^`]+)`/g)].map((m) => m[1]!));

const filesIn = (folder: string): string[] =>
  readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
    .map((f) => join(folder, f))
    .filter((f) => /\.(tsx?|m?js)$/.test(f) && statSync(join(root, f)).isFile());

const { dependencies } = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };
const isPackage = (name: string) => {
  if (name.startsWith('node:') || builtinModules.includes(name)) return true;
  const parts = name.split('/');
  return Object.hasOwn(dependencies, name.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!);
};

/** What `file` imports (static, dynamic and type imports, re-exports) from outside `folders`. */
function outside(file: string, folders: readonly string[], source = read(file)): string[] {
  return ts
    .preProcessFile(source, true, true)
    .importedFiles.map((i) => i.fileName)
    .filter((name) => {
      if (!name.startsWith('.')) return !isPackage(name);
      const target = relative(root, resolve(root, dirname(file), name));
      return !folders.some((folder) => `${target}/`.startsWith(folder));
    });
}

describe('the folders the README says to copy', () => {
  it('are named in the table, and exist', () => {
    expect(rows).toContainEqual(['src/hana/']);
    expect(rows).toContainEqual(['src/sodax/', 'src/hana/']);
    expect(rows).toContainEqual(['server/']);
    for (const folder of rows.flat()) expect([folder, folder.endsWith('/') && existsSync(join(root, folder))]).toEqual([folder, true]);
  });

  it.each(rows.map((folders) => [folders.join(' and '), folders] as const))('%s: nothing from outside, except packages', (_, folders) => {
    const files = folders.flatMap(filesIn);
    expect(files.length).toBeGreaterThan(0);
    expect(files.flatMap((f) => outside(f, folders).map((name) => `${f} imports ${name}`))).toEqual([]);
  });

  it('the check sees every kind of import', () => {
    const source = "import a from '../ui/a'; import type { B } from '../b'; export { c } from '../c'; const d = import('../d'); import 'not-installed'; import './e'; import 'viem';";
    expect(outside('src/hana/x.ts', ['src/hana/'], source)).toEqual(['../ui/a', '../b', '../c', '../d', 'not-installed']);
  });

  it('the polyfill loads before @sodax/sdk in every file that loads the SDK', () => {
    for (const file of filesIn('src/sodax/')) {
      const imports = [...read(file).matchAll(/^import (?!type\b)[^;]*?['"]([^'"]+)['"];/gm)].map((m) => m[1]!);
      const sdk = imports.indexOf('@sodax/sdk');
      if (sdk < 0) continue;
      expect([file, imports.indexOf('./polyfills') >= 0 && imports.indexOf('./polyfills') < sdk]).toEqual([file, true]);
    }
  });
});
