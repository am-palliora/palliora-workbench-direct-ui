/**
 * Wallet connect + client-side key derivation -- no backend, no server
 * ever sees a private key. Ported from palliora-gatekeeper-poc-ui's own
 * wallet.ts (confirmed working end-to-end against staging there), but
 * generalized behind an EIP-1193-shaped provider interface so MetaMask
 * and Magic Link (whose magic.rpcProvider is also EIP-1193, confirmed by
 * direct research -- see the plan) can share the exact same derivation
 * path instead of needing two copies of it.
 *
 * A fixed message is signed with the connected wallet, and chainsdk's own
 * createAccount(..., AccountSourceType.DERIVED) (keccak256 the signature,
 * poseidon2 it into a 32-byte seed) turns that signature into a
 * deterministic Substrate keypair. Same wallet + same message always
 * re-derives the same keypair, so nothing needs to be persisted.
 *
 * Two distinct fixed messages derive two independent keypairs: `signer`
 * (sr25519, pays fees and signs every extrinsic) and `encAccount`
 * (ed25519, the AsymmetricHybrid result-decryption identity).
 */
import {
  createAccount,
  AccountSourceType,
  CryptoType,
  getBalance,
  formatPaliAmount,
  type KeyringPair,
} from "@palliora.org/chainsdk";

const SIGNER_MESSAGE = "palliora-workbench-direct:signer:v1";
const ENC_ACCOUNT_MESSAGE = "palliora-workbench-direct:encaccount:v1";

export interface DerivedIdentity {
  walletAddress: string;
  walletKind: "metamask" | "magic";
  signer: KeyringPair;
  encAccount: KeyringPair;
}

/** The slice of EIP-1193 every supported wallet actually needs: request(). Both window.ethereum and magic.rpcProvider satisfy this already. */
export interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider & {
      on?: (event: string, handler: (...args: unknown[]) => void) => void;
    };
  }
}

export function hasMetaMask(): boolean {
  return typeof window !== "undefined" && !!window.ethereum;
}

function utf8ToHex(text: string): `0x${string}` {
  const bytes = new TextEncoder().encode(text);
  return ("0x" +
    Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")) as `0x${string}`;
}

async function personalSign(
  provider: Eip1193Provider,
  address: string,
  message: string,
): Promise<`0x${string}`> {
  const sig = await provider.request({
    method: "personal_sign",
    params: [utf8ToHex(message), address],
  });
  return sig as `0x${string}`;
}

/** Signs both fixed messages against whatever EIP-1193 provider + address you already have, and derives both keypairs. One wallet popup per message (2 total). Keypairs are never cached -- just re-derived each connect. */
export async function deriveIdentity(
  provider: Eip1193Provider,
  address: string,
  walletKind: "metamask" | "magic",
): Promise<DerivedIdentity> {
  const signerSig = await personalSign(provider, address, SIGNER_MESSAGE);
  const signer = await createAccount(
    signerSig,
    AccountSourceType.DERIVED,
    "workbench-signer",
    CryptoType.SR25519,
    SIGNER_MESSAGE,
  );

  const encSig = await personalSign(provider, address, ENC_ACCOUNT_MESSAGE);
  const encAccount = await createAccount(
    encSig,
    AccountSourceType.DERIVED,
    "workbench-encaccount",
    CryptoType.ED25519,
    ENC_ACCOUNT_MESSAGE,
  );

  return { walletAddress: address, walletKind, signer, encAccount };
}

/** Connects MetaMask (or another window.ethereum provider) and derives both keypairs. */
export async function connectMetaMaskAndDerive(): Promise<DerivedIdentity> {
  if (!hasMetaMask()) {
    throw new Error(
      "No EVM wallet found -- install MetaMask (or another window.ethereum provider) and reload.",
    );
  }
  const provider = window.ethereum!;
  const accounts = (await provider.request({
    method: "eth_requestAccounts",
  })) as string[];
  const address = accounts[0];
  if (!address) throw new Error("No account returned by the wallet");

  return deriveIdentity(provider, address, "metamask");
}

export async function fetchBalance(
  address: string,
): Promise<{ raw: bigint; formatted: string }> {
  const balance = await getBalance(address);
  return { raw: balance.free, formatted: formatPaliAmount(balance.free) };
}
