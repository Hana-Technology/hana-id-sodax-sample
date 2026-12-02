// @vitest-environment node
// The checks `npm run build` runs (server/build-check.ts): the settings it refuses to build with, and the check of the
// built page, on tiny made-up builds (the real build is checked by `npm run build` itself).
import { describe, expect, it } from 'vitest';
import { checkBuild, settingsProblems, type HanaEnvs } from '../server/build-check.ts';
import { partnerDefaults } from '../server/stand-in.ts';

const ENVS: HanaEnvs = {
  'sandbox-dev': { name: 'sandbox-dev', network: 'testnet', vaultOrigin: 'https://vault.test.example' },
  'made-up-main': { name: 'made-up-main', network: 'mainnet' },
};

describe('the settings a build refuses', () => {
  const ok = partnerDefaults({ PARTNER_PUBLISHABLE_KEY: 'pk_test_abc' });

  it('test keys on a test environment: no problem', () => {
    expect(settingsProblems(ok, 'sandbox-dev', ENVS)).toEqual([]);
    const own = partnerDefaults({ PARTNER_PUBLISHABLE_KEY: 'pk_test_a', PARTNER_B_PUBLISHABLE_KEY: 'pk_test_b' });
    expect(settingsProblems(own, 'sandbox-dev', ENVS)).toEqual([]);
  });

  it('no key, or one that is not a test key, for any partner', () => {
    expect(settingsProblems(partnerDefaults({}), 'sandbox-dev', ENVS)).toEqual([
      'Partner A has no publishable key: set PARTNER_PUBLISHABLE_KEY in .env.local (a pk_test_… key).',
      'Partner B has no publishable key: set PARTNER_PUBLISHABLE_KEY in .env.local (a pk_test_… key).',
    ]);
    const live = partnerDefaults({ PARTNER_PUBLISHABLE_KEY: 'pk_test_abc', PARTNER_B_PUBLISHABLE_KEY: 'pk_live_abc' });
    expect(settingsProblems(live, 'sandbox-dev', ENVS)).toEqual([
      "Partner B's publishable key is not a test key (pk_test_…). This demo runs on test networks only.",
    ]);
    for (const key of ['pk_test_', 'pk_live_abc', 'abc', ' pk_test_abc'])
      expect(settingsProblems(partnerDefaults({ PARTNER_PUBLISHABLE_KEY: key }), 'sandbox-dev', ENVS)).toHaveLength(2);
  });

  it('an environment that is not a test one, or not one of the SDK’s', () => {
    expect(settingsProblems(ok, 'made-up-main', ENVS)).toEqual([
      'VITE_HANA_ENV "made-up-main" is not a test environment (its network is mainnet).',
    ]);
    for (const name of ['', 'nowhere', 'constructor', '__proto__'])
      expect(settingsProblems(ok, name, ENVS)[0]).toMatch(/is not one of Journear Passport's environments/);
  });
});

/** A made-up build: index.html loads main.js, which imports shared.js statically and the SDK's chunk on demand. */
function build(over: Record<string, string | undefined> = {}) {
  const files: Record<string, string | undefined> = {
    'index.html':
      '<!doctype html><head><script type="module" crossorigin src="/assets/index-a.js"></script>' +
      '<link rel="stylesheet" crossorigin href="/assets/index-b.css"></head><body></body>',
    'assets/index-a.js':
      'import{s as x}from"./shared-c.js";' +
      // The code panel's text (a string) names the SDK: that is not an import.
      'const raw="import { createHanaClient } from \'@hana-id/web\';\\nimport x from \'./journear-passport-sdk-d.js\'";' +
      'const o=["https://vault.test.example"];' +
      'const load=()=>import("./journear-passport-sdk-d.js");export{load,raw,o};',
    'assets/shared-c.js': 'export const s=1;',
    'assets/index-b.css': 'body{background:url(/assets/bg.png)}',
    'assets/journear-passport-sdk-d.js': 'import"./journear-passport-sdk-e.js";import"./index-a.js";export const h=1;',
    'assets/journear-passport-sdk-e.js': 'export const e=1;',
    ...over,
  };
  const names = Object.keys(files).filter(f => files[f] !== undefined);
  return { read: (f: string) => files[f], names };
}
const ORIGINS = ['https://vault.test.example', 'https://auth.test.example'];
const check = (over?: Record<string, string | undefined>) => {
  const b = build(over);
  return checkBuild(b.read, b.names, ORIGINS);
};

describe("the check of the built page (nothing of Journear Passport's without the on-demand import)", () => {
  it('passes a build that loads the SDK only on demand', async () => {
    const r = await check();
    expect(r.problems).toEqual([]);
    expect(r.loaded.sort()).toEqual(['assets/index-a.js', 'assets/index-b.css', 'assets/shared-c.js', 'index.html']);
    expect(r.onDemand).toEqual(['assets/journear-passport-sdk-d.js']);
  });

  it('fails a static import of an SDK chunk, directly or through another file', async () => {
    const direct = await check({ 'assets/index-a.js': 'import"./journear-passport-sdk-d.js";import("./journear-passport-sdk-d.js");' });
    expect(direct.problems.join('\n')).toMatch(/index-a\.js imports \.\/journear-passport-sdk-d\.js statically/);
    const through = await check({ 'assets/shared-c.js': 'export{h}from"./journear-passport-sdk-d.js";' });
    expect(through.problems.join('\n')).toMatch(/shared-c\.js imports \.\/journear-passport-sdk-d\.js statically/);
    expect(through.problems.join('\n')).toMatch(/assets\/journear-passport-sdk-d\.js loads with the page/);
  });

  it('fails an @hana-id file or a Journear Passport address imported statically', async () => {
    const pkg = await check({
      'assets/shared-c.js': 'import"./@hana-id/web/dist/index.js";export const s=1;',
      'assets/@hana-id/web/dist/index.js': 'export{}',
    });
    expect(pkg.problems.join('\n')).toMatch(/imports \.\/@hana-id\/web\/dist\/index\.js statically/);
    const url = await check({ 'assets/shared-c.js': 'import"https://auth.test.example/sdk.js";export const s=1;' });
    expect(url.problems.join('\n')).toMatch(/imports https:\/\/auth\.test\.example\/sdk\.js statically/);
  });

  it('fails a modulepreload, preload, script or preconnect for one in index.html', async () => {
    const tags = [
      '<link rel="modulepreload" crossorigin href="/assets/journear-passport-sdk-d.js">',
      '<link rel="preload" as="script" href="/assets/journear-passport-sdk-e.js">',
      '<link rel="preconnect" href="https://vault.test.example">',
      '<link rel="dns-prefetch" href="//auth.test.example">',
      '<script src="https://auth.test.example/x.js"></script>',
      '<iframe src="https://vault.test.example/frame"></iframe>',
    ];
    for (const tag of tags) {
      const html = build().read('index.html')?.replace('</head>', `${tag}</head>`);
      const r = await check({ 'index.html': html });
      expect(r.problems.length, tag).toBeGreaterThan(0);
    }
  });

  it('fails a stylesheet that loads a Journear Passport address', async () => {
    const r = await check({ 'assets/index-b.css': '@import "https://auth.test.example/x.css";' });
    expect(r.problems.join('\n')).toMatch(/index-b\.css loads https:\/\/auth\.test\.example/);
  });

  it('fails a build without the SDK chunks, or where nothing imports them on demand (the SDK folded into the page)', async () => {
    const none = await check({ 'assets/journear-passport-sdk-d.js': undefined, 'assets/journear-passport-sdk-e.js': undefined });
    expect(none.problems.join('\n')).toMatch(/No journear-passport-sdk-… chunk in the build/);
    const unused = await check({ 'assets/index-a.js': 'import"./shared-c.js";' });
    expect(unused.problems.join('\n')).toMatch(/No file the page loads imports a journear-passport-sdk-… chunk on demand/);
  });

  it('fails without index.html', async () => {
    expect((await check({ 'index.html': undefined })).problems).toEqual(['There is no index.html in the build.']);
  });
});
