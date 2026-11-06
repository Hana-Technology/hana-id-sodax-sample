import { describeError } from '../hana/errors';
import type { DemoChain } from '../tokens';
import { ErrorNotice, Notice } from './Notice';

/** The warning Hana's mainnet demo exception asks every page that moves mainnet funds to show. */
export function RealFundsWarning() {
  return (
    <Notice tone="danger">
      <p>
        <strong>Real funds, test custody: these funds may be lost.</strong> These are Base and Stellar mainnet balances in
        a wallet whose keys come from Hana’s test (NEAR testnet) MPC. Keep less than $10 in it and swap less than $10 at a
        time.
      </p>
    </Notice>
  );
}

/** True for Hana's refusal of a mainnet signature from a test app: 4100 with reason `mainnet_not_allowed`. */
export const isMainnetRefusal = (error: unknown) => describeError(error).reason === 'mainnet_not_allowed';

/**
 * A failed signature: Hana's mainnet refusal explained (the expected outcome until the demo exception is on for this
 * app), any other error with the support details.
 */
export function SigningError({ error, chain, title = 'Not signed.' }: { error: unknown; chain: DemoChain; title?: string }) {
  if (!isMainnetRefusal(error)) return <ErrorNotice error={error} title={title} />;
  const info = describeError(error);
  return (
    <Notice tone="info">
      <p>
        <strong>Mainnet signing needs Hana’s mainnet demo exception for this app.</strong> Hana refused before anything was
        signed (code <code>{info.rpcCode ?? info.code}</code>, reason <code>mainnet_not_allowed</code>): this is a test
        app (pk_test_ key), and test apps sign for test networks only. Hana is adding a sandbox exception for one internal
        demo app (mainnet Base and Stellar, under $10 a transaction); until it is deployed and turned on for this app,
        every signature on this page stops here. Balances, quotes and the built transaction above are real.
      </p>
      {chain === 'base' ? (
        <p>
          On Base, Hana’s SDK 0.2.0 itself also refuses mainnet EVM chains for a test key, in the page, before asking the
          vault. Signing on Base needs an SDK release that knows about the exception too.
        </p>
      ) : null}
    </Notice>
  );
}
