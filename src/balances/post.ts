// A JSON POST with a timeout, for the Solana and Sui balance readers. Kept apart so tests pass recorded answers in
// place of the network (each reader takes a `JsonPost`).

/** Sends `body` as JSON; resolves with the HTTP status and the parsed answer. */
export type JsonPost = (body: unknown) => Promise<{ status: number; json: unknown }>;

/** POSTs to `url`, 15 s at most. `what` names the service in errors ("Solana node", "Sui GraphQL"). */
export const postJson =
  (url: string, what: string): JsonPost =>
  async (body) => {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
    try {
      return { status: res.status, json: (await res.json()) as unknown };
    } catch {
      throw new Error(`${what} answered ${res.status}`);
    }
  };
