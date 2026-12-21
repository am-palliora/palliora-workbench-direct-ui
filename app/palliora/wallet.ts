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

// Magic Link's own publishable key -- a PUBLIC key by Magic's own design
// (meant to be embedded in client code, same as a Stripe publishable
// key), not a secret. Same key palliora-workbench-adapter's server-side
// flow already uses (its .env's MAGIC_PUBLISHABLE_KEY) -- one Magic
// Link app backs both. The admin SECRET key stays out of this fork
// entirely (see config.ts's doc comment); nothing here ever needs it,
// since there's no backend to verify a DID token against.
const MAGIC_PUBLISHABLE_KEY = "pk_live_422BF63AE999904D";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let magicInstance: any = null;

async function getMagic() {
  if (!magicInstance) {
    const { Magic } = await import("magic-sdk");
    magicInstance = new Magic(MAGIC_PUBLISHABLE_KEY);
  }
  return magicInstance;
}

/** Signs in with Magic Link's email OTP flow and derives both keypairs from magic.rpcProvider -- the same EIP-1193 surface window.ethereum exposes, confirmed in palliora-workbench-adapter's own login.html. No backend involved: unlike that adapter's server-verified flow, the on-chain derivation here runs entirely client-side already, so there's nothing to verify a DID token against. */
export async function connectMagicAndDerive(email: string): Promise<DerivedIdentity> {
  const magic = await getMagic();
  await magic.auth.loginWithEmailOTP({ email });
  // magic-sdk 33.x's getInfo() dropped the flat `publicAddress` field
  // login.html's (older-SDK) version reads -- it now lives nested under
  // wallets.ethereum, part of Magic's multi-chain wallet model. Found
  // live: the flat field is always undefined on this SDK version, so
  // this threw "did not return an account address" on every single
  // sign-in, successful or not.
  const metadata = await magic.user.getInfo();
  const publicAddress = metadata?.wallets?.ethereum?.publicAddress;
  if (!publicAddress) {
    throw new Error("Magic Link sign-in did not return an Ethereum account address");
  }
  return deriveIdentity(magic.rpcProvider, publicAddress, "magic");
}

export async function fetchBalance(
  address: string,
): Promise<{ raw: bigint; formatted: string }> {
  const balance = await getBalance(address);
  return { raw: balance.free, formatted: formatPaliAmount(balance.free) };
}
