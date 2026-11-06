// Turns whatever a Hana call rejected with into something to show the user and to send Hana's support.
//
// - `hana.*` methods reject with a HanaError: `code` is a string ('login_cancelled', …) or a number (4001, …).
// - `hana.ethereum` (EIP-1193) and the Sodax EVM adapter reject with a ProviderRpcError: `code` is always a number and
//   the Hana code is in `data.code`.
// - Either way `data.reason` refines the code, and an error that came from Hana's API carries `data.requestId` (D405).
// Codes and advice follow docs/integration.md section 13 ("Errors").

export interface ErrorInfo {
  /** The Hana code: the string code when there is one ('mainnet_not_allowed' style reasons are in `reason`). */
  code: string;
  /** The numeric EIP-1193 code, when the error came from the provider. */
  rpcCode: number | null;
  reason: string | null;
  /** The Hana API request ID: send it to Hana with the user's Support ID. */
  requestId: string | null;
  message: string;
  /** What the user (or you) can do about it, in plain words. */
  hint: string;
}

const HINTS: Record<string, string> = {
  '4001': 'The request was declined or the Hana window was closed. Try again when you are ready.',
  '4100': 'Hana did not allow this request. Check that you are signed in and on a test network.',
  '4200': 'Hana does not support this method.',
  '4900': 'The connection to Hana was lost. Reload the page and sign in again.',
  '4902': 'This chain is not set up in createHana({ evm: { chains } }).',
  vault_unavailable: 'Hana could not load. Check that this page’s origin is allowed for your publishable key.',
  popup_blocked: 'The browser blocked the Hana window. Allow pop-ups for this site and try again.',
  coop_blocks_popup: 'The Hana window closed before it connected. Check the page’s Cross-Origin-Opener-Policy.',
  login_timeout: 'Sign-in took too long. Try again.',
  login_cancelled: 'Sign-in was cancelled. You can start again at any time.',
  login_method_unavailable: 'This sign-in method is not turned on for this app yet. Try the other one.',
  code_invalid: 'That email code was not accepted. Request a new code and try again.',
  challenge_expired: 'The email code expired. Request a new one.',
  link_pending: 'This sign-in method is waiting to join an existing wallet. Use the wallet’s other method for now.',
  link_refused: 'These sign-in methods can’t be linked. The wallet’s own method still works.',
  google_error: 'Google returned an error. Try again.',
  rate_limited: 'Too many requests in a short time. Wait a minute and try again.',
  api_unavailable: 'Hana’s service did not answer. Try again in a few minutes.',
  identity_unavailable: 'Hana could not issue an identity token right now. Try again shortly.',
  session_ended: 'Your Hana session has ended. Sign in again.',
  storage_unavailable: 'The browser blocked the storage Hana needs. Allow site data or try another browser.',
  derive_failed: 'Hana could not prepare the wallet. Sign in again.',
};

const REASON_HINTS: Record<string, string> = {
  mainnet_not_allowed: 'This is a test app (pk_test_ key): Hana signs for test networks only and refused before signing.',
  no_answer:
    'The Hana vault did not answer. Usually this page’s origin is not (yet) an allowed origin for the key, or the key is unknown. A new origin takes effect about a minute after it is announced on sandbox-dev.',
  csp_frame_src: 'This page’s Content-Security-Policy blocks the Hana vault frame. Allow it in frame-src.',
  frame_timeout: 'The Hana vault frame did not load in time. Check the network and reload.',
  ready_timeout: 'Hana answered but did not finish starting. Reload in a moment.',
  popup_closed: 'The Hana window was closed before sign-in finished.',
  raw_not_allowed_for_test_apps: 'Raw signing is never available to test apps.',
  receipt_rpc_unreachable: 'The RPC used for receipts could not be reached. Nothing was signed.',
  receipt_rpc_wrong_chain: 'The receipt RPC is on a different chain than the provider.',
};

function str(v: unknown): string | null {
  return typeof v === 'string' && v ? v : null;
}

export function describeError(e: unknown): ErrorInfo {
  const err = (e ?? {}) as { code?: unknown; message?: unknown; data?: unknown; requestId?: unknown };
  const data = (err.data && typeof err.data === 'object' ? err.data : {}) as Record<string, unknown>;
  const rpcCode = typeof err.code === 'number' ? err.code : null;
  // The provider puts the Hana code in data.code; a HanaError has it in code itself.
  const hanaCode = str(data.code) ?? (typeof err.code === 'string' ? err.code : null);
  const code = hanaCode ?? (rpcCode !== null ? String(rpcCode) : 'unknown');
  const reason = str(data.reason);
  const requestId = str(err.requestId) ?? str(data.requestId);
  const message = str(err.message) ?? String(e);
  const hint =
    (reason && REASON_HINTS[reason]) ??
    HINTS[code] ??
    (rpcCode !== null ? HINTS[String(rpcCode)] : undefined) ??
    'Something went wrong. If it keeps happening, send Hana the details below.';
  return { code, rpcCode: rpcCode !== null && String(rpcCode) !== code ? rpcCode : null, reason, requestId, message, hint };
}

/** One line for a support ticket: what Hana asks for in docs/integration.md "Getting help". */
export function supportLine(info: ErrorInfo, supportId: string | null, at: Date = new Date()): string {
  return [
    `code=${info.code}`,
    info.rpcCode !== null ? `rpc=${info.rpcCode}` : null,
    info.reason ? `reason=${info.reason}` : null,
    info.requestId ? `requestId=${info.requestId}` : null,
    supportId ? `supportId=${supportId}` : null,
    `at=${at.toISOString()}`,
    `origin=${typeof location !== 'undefined' ? location.origin : 'n/a'}`,
  ]
    .filter(Boolean)
    .join(' ');
}
