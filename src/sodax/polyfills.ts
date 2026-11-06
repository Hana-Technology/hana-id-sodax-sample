// @sodax/sdk expects Node's Buffer as a global (some of its chain libraries use it when they load). Browsers don't
// have one, so set it before the SDK is imported. Import this module first wherever @sodax/sdk is used.
import { Buffer } from 'buffer';

const g = globalThis as { Buffer?: unknown };
g.Buffer ??= Buffer;
