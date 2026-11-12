import { Eye, X } from '@phosphor-icons/react';
import { useState } from 'react';
import { href } from '../route';
import { isEvmAddress, isStellarAccount, usePreview } from './addresses';

/**
 * While signed out: look at any public address pair, read-only. Handy to check the balances and the quotes before
 * funding a wallet, or to show the page without signing in. Nothing is stored except in this tab.
 */
export function PreviewForm() {
  const { preview, setPreview } = usePreview();
  const [evm, setEvm] = useState(preview?.evm ?? '');
  const [stellar, setStellar] = useState(preview?.stellar ?? '');
  const evmBad = evm.trim() !== '' && !isEvmAddress(evm);
  const stellarBad = stellar.trim() !== '' && !isStellarAccount(stellar);
  const ready = isEvmAddress(evm) && isStellarAccount(stellar);

  return (
    <form
      className="preview-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) setPreview({ evm: evm.trim(), stellar: stellar.trim() });
      }}
    >
      <p>
        <strong>Signed out.</strong> <a href={href('connect')}>Sign in</a> to see your own Journear wallets, or look at any
        public address (read-only: nothing can be signed).
      </p>
      <div className="preview-fields">
        <div className="field">
          <label htmlFor="preview-evm">Base address</label>
          <input
            id="preview-evm"
            className="input mono"
            placeholder="0x…"
            spellCheck={false}
            autoComplete="off"
            value={evm}
            aria-invalid={evmBad}
            onChange={(e) => setEvm(e.target.value)}
          />
          {evmBad ? <span className="help">An EVM address is 0x and 40 hex characters.</span> : null}
        </div>
        <div className="field">
          <label htmlFor="preview-stellar">Stellar account</label>
          <input
            id="preview-stellar"
            className="input mono"
            placeholder="G…"
            spellCheck={false}
            autoComplete="off"
            value={stellar}
            aria-invalid={stellarBad}
            onChange={(e) => setStellar(e.target.value)}
          />
          {stellarBad ? <span className="help">A Stellar account is G and 55 more characters.</span> : null}
        </div>
      </div>
      <div className="actions">
        <button type="submit" className="btn btn-secondary" disabled={!ready}>
          <Eye size={18} aria-hidden />
          Preview these addresses
        </button>
        {preview ? (
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => {
              setPreview(null);
              setEvm('');
              setStellar('');
            }}
          >
            <X size={16} aria-hidden />
            Clear
          </button>
        ) : null}
      </div>
    </form>
  );
}
