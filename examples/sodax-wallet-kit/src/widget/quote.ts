// A real quote from Sodax for the stand-in widget: `sodax.swaps.getQuote` from Sodax's public SDK (`@sodax/sdk`
// 2.3.0). A quote is a read: it needs no wallet, no funds and no backend of ours. Sodax has no testnet, so the quote
// is for Base and Stellar mainnet at live prices. This demo never builds or sends a swap: the widget stops at a
// signature that moves nothing.
import { ChainKeys } from '@sodax/types';
import { formatUnits, parseUnits } from 'viem';

export const PAIR = {
  from: { symbol: 'USDC', chain: 'Base', decimals: 6, address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', key: ChainKeys.BASE_MAINNET },
  to: { symbol: 'XLM', chain: 'Stellar', decimals: 7, address: 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA', key: ChainKeys.STELLAR_MAINNET },
} as const;

export type Quote = { amountIn: string; amountOut: string; at: number };

type SodaxInstance = InstanceType<Awaited<typeof import('@sodax/sdk')>['Sodax']>;
let sodax: Promise<SodaxInstance> | undefined;

// Sodax's SDK is loaded when the widget first asks for a quote (it is large), and kept for the page.
function getSodax(): Promise<SodaxInstance> {
  sodax ??= import('@sodax/sdk').then(async ({ Sodax }) => {
    const s = new Sodax();
    await s.config.initialize();
    return s;
  });
  sodax.catch(() => (sodax = undefined));
  return sodax;
}

/** How much XLM on Stellar `amount` USDC on Base buys right now, as Sodax's solver quotes it. */
export async function getQuote(amount: string): Promise<Quote> {
  const amountIn = parseUnits(amount, PAIR.from.decimals);
  if (amountIn <= 0n) throw new Error('Enter an amount above 0');
  const s = await getSodax();
  const r = await s.swaps.getQuote({
    token_src: PAIR.from.address,
    token_src_blockchain_id: PAIR.from.key,
    token_dst: PAIR.to.address,
    token_dst_blockchain_id: PAIR.to.key,
    amount: amountIn,
    quote_type: 'exact_input',
  });
  if (!r.ok) {
    const e = r.error as { detail?: { message?: string }; message?: string };
    throw new Error(e.detail?.message ?? e.message ?? 'Sodax gave no quote');
  }
  const out = Number(formatUnits(r.value.quoted_amount, PAIR.to.decimals));
  return { amountIn: amount, amountOut: out.toLocaleString('en-US', { maximumFractionDigits: 4 }), at: Date.now() };
}

/** The message the widget asks the wallet to sign: the quote, in words. Signing it moves no funds. */
export const quoteMessage = (partner: string, q: Quote): string =>
  [
    `${partner}: swap widget demo`,
    `Quote from Sodax: ${q.amountIn} ${PAIR.from.symbol} on ${PAIR.from.chain} for about ${q.amountOut} ${PAIR.to.symbol} on ${PAIR.to.chain}`,
    `Quoted at ${new Date(q.at).toISOString()}`,
    'This signature moves no funds.',
  ].join('\n');
