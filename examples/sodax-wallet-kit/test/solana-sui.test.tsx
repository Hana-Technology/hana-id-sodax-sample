// Journear Passport in the kit's Solana and Sui wallet lists (src/journear/chains.ts), inside Sodax's real wallet kit
// (`@sodax/wallet-sdk-react` 2.4.0 with a Solana slot on devnet and a Sui slot on testnet, as src/widget/testnets.ts
// mounts them), with Journear Passport's real Sodax add-on (`@hana-id/sodax/solana`, `/sui`, from vendor/next/) and a
// stand-in client in place of `createHana`'s (no network, no window): listed on both chains, connected through the
// kit, a message signed through the kit, and gone from both lists once unlisted. And the widget's two plain sends
// (src/widget/sends.ts): the Solana one is what Journear Passport's Solana wallet passes to the vault, a send to the
// user's own address is refused, and the Sui one is one split of the gas coin and one transfer.
import '../src/polyfills.ts';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { Keypair, PublicKey } from '@solana/web3.js';
import { ChainKeys } from '@sodax/types';
import { SodaxWalletProvider, useXConnect, useXConnectors, useXSignMessage, type IXConnector, type SodaxWalletConfig } from '@sodax/wallet-sdk-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getWallets } from '@wallet-standard/app';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listOnSolanaAndSui } from '../src/journear/chains.ts';
import { LAMPORTS, MIST, solanaPlainSend, suiPlainSend } from '../src/widget/sends.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NAME = 'Journear Passport';
const solanaKey = Keypair.generate();
const suiKey = Ed25519Keypair.generate();
const SOLANA = solanaKey.publicKey.toBase58();
const SUI = suiKey.getPublicKey().toSuiAddress();

type Listener = (addresses: unknown) => void;

/** What the two `register…` functions use of `createHana`'s client, signed in on both chains. */
function standInClient() {
  const listeners = new Set<Listener>();
  const calls: { solanaTx: Array<{ network: string; transaction: Uint8Array }>; solanaMessages: Uint8Array[]; suiMessages: Uint8Array[] } = {
    solanaTx: [],
    solanaMessages: [],
    suiMessages: [],
  };
  const client = {
    addresses: { solana: SOLANA, sui: SUI },
    login: vi.fn(async () => client.addresses),
    on: (event: string, l: Listener) => event === 'accountsChanged' && listeners.add(l),
    removeListener: (_event: string, l: Listener) => listeners.delete(l),
    prepareApproval: () => ({ cancel() {} }),
    solana: {
      address: SOLANA as string | null,
      publicKey: solanaKey.publicKey.toBytes(),
      signTransaction: vi.fn(async (input: { network: string; transaction: Uint8Array }) => {
        calls.solanaTx.push(input);
        return { signature: 'stand-in', signedTransaction: Buffer.from(input.transaction).toString('base64') };
      }),
      signMessage: vi.fn(async ({ message }: { message: Uint8Array }) => {
        calls.solanaMessages.push(message);
        return { signature: new Uint8Array(64), signedMessage: message, publicKey: solanaKey.publicKey.toBytes() };
      }),
    },
    sui: {
      address: SUI as string | null,
      get publicKey() {
        return suiKey.getPublicKey().toRawBytes();
      },
      signTransaction: vi.fn(),
      signPersonalMessage: vi.fn(async ({ message }: { message: Uint8Array }) => {
        calls.suiMessages.push(message);
        return { bytes: Buffer.from(message).toString('base64'), signature: (await suiKey.signPersonalMessage(message)).signature };
      }),
    },
  };
  return { client: client as never, calls };
}

const ours = (chain: string) => getWallets().get().filter(w => w.name === NAME && w.chains.includes(chain as `${string}:${string}`));

let unlist: (() => void) | undefined;
let root: Root | undefined;
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  unlist?.();
  unlist = undefined;
  await act(async () => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
});

describe('listOnSolanaAndSui', () => {
  it('lists Journear Passport on Solana devnet and Sui testnet, and takes it out of both lists again', async () => {
    const { client } = standInClient();
    const errors: unknown[] = [];
    unlist = await listOnSolanaAndSui(client, { solana: { network: 'devnet' }, sui: { network: 'testnet', grpcUrl: 'https://sui.invalid' } }, () => false, (_c, e) => errors.push(e));
    expect(errors).toEqual([]);
    expect(ours('solana:devnet')).toHaveLength(1);
    expect(ours('sui:testnet')).toHaveLength(1);
    expect(ours('solana:mainnet')).toHaveLength(0);
    expect(ours('sui:mainnet')).toHaveLength(0);
    unlist();
    unlist = undefined;
    expect(ours('solana:devnet')).toHaveLength(0);
    expect(ours('sui:testnet')).toHaveLength(0);
  });

  it('lists only the chains asked for, and nothing once stopped', async () => {
    const { client } = standInClient();
    unlist = await listOnSolanaAndSui(client, { solana: { network: 'devnet' } }, () => false, () => {});
    expect(ours('solana:devnet')).toHaveLength(1);
    expect(ours('sui:testnet')).toHaveLength(0);
    unlist();
    unlist = await listOnSolanaAndSui(client, { solana: { network: 'devnet' }, sui: { network: 'testnet', grpcUrl: 'https://sui.invalid' } }, () => true, () => {});
    expect(ours('solana:devnet')).toHaveLength(0);
    expect(ours('sui:testnet')).toHaveLength(0);
  });

  it('reports a chain it can’t list and still lists the other', async () => {
    const { client } = standInClient();
    const broken = { ...(client as object), sui: undefined } as never;
    const errors: string[] = [];
    unlist = await listOnSolanaAndSui(broken, { solana: { network: 'devnet' }, sui: { network: 'testnet', grpcUrl: 'https://sui.invalid' } }, () => false, c => errors.push(c));
    expect(errors).toEqual(['Sui']);
    expect(ours('solana:devnet')).toHaveLength(1);
  });
});

// The widget's slots (src/widget/testnets.ts), without the Journear Passport component: the lists are the kit's own.
const config: SodaxWalletConfig = {
  SOLANA: { autoConnect: false, chains: { [ChainKeys.SOLANA_MAINNET]: { rpcUrl: 'https://api.devnet.solana.com' } } },
  SUI: { autoConnect: false, network: 'testnet', chains: { [ChainKeys.SUI_MAINNET]: { grpcUrl: 'https://sui.invalid' } } },
};

type Probe = {
  solana: IXConnector[];
  sui: IXConnector[];
  connect?: ReturnType<typeof useXConnect>['mutateAsync'];
  sign?: ReturnType<typeof useXSignMessage>['mutateAsync'];
};
const probe: Probe = { solana: [], sui: [] };
function Probe() {
  probe.solana = useXConnectors({ xChainType: 'SOLANA' });
  probe.sui = useXConnectors({ xChainType: 'SUI' });
  probe.connect = useXConnect().mutateAsync;
  probe.sign = useXSignMessage().mutateAsync;
  return null;
}

async function mountKit() {
  const el = document.createElement('div');
  document.body.append(el);
  root = createRoot(el);
  await act(async () =>
    root!.render(
      <QueryClientProvider client={new QueryClient()}>
        <SodaxWalletProvider config={config}>
          <Probe />
        </SodaxWalletProvider>
      </QueryClientProvider>,
    ),
  );
}

const settle = () => act(async () => new Promise(r => setTimeout(r, 20)));

describe('in Sodax’s wallet kit (Solana devnet and Sui testnet slots)', () => {
  it('is in the kit’s Solana and Sui lists, connects through the kit and signs a message there; unlisted, it is gone', async () => {
    const { client, calls } = standInClient();
    // Offline: the kit's Sui slot (dapp-kit) fetches the Slush wallet's metadata from Mysten as it starts.
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline in tests'))));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await mountKit();
    unlist = await listOnSolanaAndSui(client, { solana: { network: 'devnet' }, sui: { network: 'testnet', grpcUrl: 'https://sui.invalid' } }, () => false, () => {});
    await settle();
    const solana = probe.solana.find(c => c.name === NAME);
    const sui = probe.sui.find(c => c.name === NAME);
    expect(solana).toBeDefined();
    expect(sui).toBeDefined();

    await act(async () => void (await probe.connect!(solana!)));
    await settle();
    await act(async () => void (await probe.sign!({ xChainType: 'SOLANA', message: 'hello from the kit' })));
    expect(new TextDecoder().decode(calls.solanaMessages[0])).toBe('hello from the kit');

    await act(async () => void (await probe.connect!(sui!)));
    await settle();
    await act(async () => void (await probe.sign!({ xChainType: 'SUI', message: 'hello from the kit' })));
    expect(new TextDecoder().decode(calls.suiMessages[0])).toBe('hello from the kit');

    unlist();
    unlist = undefined;
    await settle();
    expect(probe.solana.find(c => c.name === NAME)).toBeUndefined();
    expect(probe.sui.find(c => c.name === NAME)).toBeUndefined();
  });
});

describe('the widget’s plain sends', () => {
  async function solanaWallet() {
    const { client, calls } = standInClient();
    unlist = await listOnSolanaAndSui(client, { solana: { network: 'devnet' } }, () => false, () => {});
    const [wallet] = ours('solana:devnet');
    const features = wallet!.features as Record<string, Record<string, (...a: unknown[]) => Promise<unknown>>>;
    const { accounts } = (await features['standard:connect']!.connect!()) as { accounts: Array<{ address: string }> };
    const sign = (transaction: Uint8Array) => features['solana:signTransaction']!.signTransaction!({ account: accounts[0], chain: 'solana:devnet', transaction });
    return { sign, calls };
  }
  const bytes = (to: PublicKey) =>
    new Uint8Array(solanaPlainSend({ from: solanaKey.publicKey, to, lamports: LAMPORTS, blockhash: Keypair.generate().publicKey.toBase58() }).serialize({ requireAllSignatures: false, verifySignatures: false }));

  it('Solana: Journear Passport’s wallet passes the widget’s send to the vault as it is, on devnet', async () => {
    const { sign, calls } = await solanaWallet();
    const tx = bytes(Keypair.generate().publicKey);
    await sign(tx);
    expect(calls.solanaTx).toHaveLength(1);
    expect(calls.solanaTx[0]!.network).toBe('devnet');
    expect(Buffer.from(calls.solanaTx[0]!.transaction).equals(Buffer.from(tx))).toBe(true);
  });

  it('Solana: a send to the user’s own address is refused before the vault', async () => {
    const { sign, calls } = await solanaWallet();
    await expect(sign(bytes(solanaKey.publicKey))).rejects.toMatchObject({ code: 4100, data: { reason: 'solana_send_to_self' } });
    expect(calls.solanaTx).toHaveLength(0);
  });

  it('Sui: one split of the gas coin, then one transfer of the new coin to the recipient, sent by the user', async () => {
    const to = Ed25519Keypair.generate().getPublicKey().toSuiAddress();
    const json = JSON.parse(await suiPlainSend({ from: SUI, to, mist: MIST }).toJSON()) as {
      sender: string;
      commands: Array<Record<string, { coin?: { $kind: string }; address?: unknown }>>;
      inputs: Array<{ Pure?: { bytes: string } }>;
    };
    expect(json.sender).toBe(SUI);
    expect(json.commands.map(c => Object.keys(c)[0])).toEqual(['SplitCoins', 'TransferObjects']);
    expect(json.commands[0]!.SplitCoins!.coin).toEqual({ GasCoin: true });
  });
});
