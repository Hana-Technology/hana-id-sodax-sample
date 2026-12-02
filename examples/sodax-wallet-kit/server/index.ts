// The hosted copy's Worker (wrangler.jsonc `main`). The partners and their starting switches, keys included, are
// written by `npm run build` from .env.local into build/partner-defaults.json (not committed, not served as a file);
// wrangler bundles them into the Worker. Without a build first, `wrangler deploy` stops: the file is missing.
import partners from '../build/partner-defaults.json';
import { parsePartners } from './stand-in.ts';
import { createWorker } from './worker.ts';

export default createWorker(parsePartners(partners));
