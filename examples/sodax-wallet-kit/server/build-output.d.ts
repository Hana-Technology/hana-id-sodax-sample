// build/partner-defaults.json is written by `npm run build` (vite.config.ts); it doesn't exist before the first build.
// server/index.ts checks what it holds (`parsePartners`).
declare module '*/build/partner-defaults.json' {
  const partners: unknown;
  export default partners;
}
