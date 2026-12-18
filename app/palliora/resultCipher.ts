/**
 * AsymmetricHybrid result-cipher helpers -- ported near-verbatim from
 * palliora-workbench-adapter's src/resultCipher.ts. Already backend-free:
 * `encAccount` is passed in by the caller (our own wallet-derived
 * keypair, never a server-resolved one), so this is pure crypto.
 */
import {
  getApi,
  gen_shared_key,
  decrypt,
  generateRandomBytes,
  hexToUint8Array,
  type KeyringPair,
} from "@palliora.org/chainsdk";
import { config } from "./config";

/**
 * Fallback node encryption public key, confirmed live to be the actual
 * correct key for wss://staging.manas-rpc.palliora.org's guardians (see
 * palliora-workbench-adapter's own resultCipher.ts for the full history).
 * Override per-guardian via config.guardianNodePubkeys if pointing at a
 * different network.
 */
const FALLBACK_DEVNET_NODE_PUBKEY_HEX =
  "0x3b69e6c40864462682276fdbbad239a56f8c0d83a4d77a252df95bd6dff65dd0";

let warnedAboutFallbackPubkey = false;

const stripHex = (hex: string) => (hex.startsWith("0x") ? hex.slice(2) : hex);
const toBytes = (hex: string) =>
  hexToUint8Array(stripHex(hex) as `0x${string}`);

/**
 * `staking.guardians(address).pubKey` is the guardian's sr25519
 * *signing* key, not an Ed25519 *encryption* key -- structurally never a
 * valid Ed25519 curve point, so gen_shared_key throws on it rather than
 * just deriving the wrong secret.
 */
function isValidEd25519Point(bytes: Uint8Array): boolean {
  try {
    gen_shared_key(generateRandomBytes(32), bytes);
    return true;
  } catch {
    return false;
  }
}

export async function resolveGuardianNodePubkey(
  guardianAddress: string,
): Promise<Uint8Array> {
  const configured = config.guardianNodePubkeys[guardianAddress];
  if (configured) return toBytes(configured);

  try {
    const api = await getApi();
    if (api) {
      const prefs = await api.query.staking.guardians(guardianAddress);
      const human = prefs?.toJSON?.() as { pubKey?: string } | null;
      if (human?.pubKey && !/^0x0+$/.test(human.pubKey)) {
        const candidate = toBytes(human.pubKey);
        if (isValidEd25519Point(candidate)) return candidate;
      }
    }
  } catch {
    // fall through to the hardcoded fallback below
  }

  if (!warnedAboutFallbackPubkey) {
    warnedAboutFallbackPubkey = true;
    console.warn(
      `[resultCipher] no configured/on-chain node pubkey for guardian ${guardianAddress} -- using the ` +
        "hardcoded devnet example key. Set config.guardianNodePubkeys to override for any guardian that isn't the example devnet one.",
    );
  }
  return toBytes(FALLBACK_DEVNET_NODE_PUBKEY_HEX);
}

export function buildResultCipher(
  recipientPubKey: Uint8Array,
  nodePubKey: Uint8Array,
  nonce: Uint8Array,
) {
  return {
    AsymmetricHybrid: {
      asymmetricParams: {
        Ed25519: {
          recipientPublicKey: Array.from(recipientPubKey),
          ephemeralPublicKey: Array.from(nodePubKey),
          kdf: "HkdfSha256",
          salt: null,
          info: null,
        },
      },
      symmetricParams: { ChaCha20Poly1305: { nonce: Array.from(nonce) } },
    },
  };
}

/**
 * Decrypts a settled AsymmetricHybrid result. `resultCiphertext`/
 * `resultNonce` come straight off the decoded compute.result extrinsic.
 */
export function decryptResult(
  resultCiphertext: Uint8Array,
  resultNonce: Uint8Array,
  encAccount: KeyringPair,
  nodePubKey: Uint8Array,
): string {
  // The raw Ed25519 secret scalar is the last 32 bytes of the
  // PKCS8-encoded private key.
  const selfKey = encAccount.encodePkcs8().slice(16, 48);
  const sharedKey = gen_shared_key(selfKey, nodePubKey);
  const decrypted = decrypt(resultCiphertext, sharedKey, resultNonce);
  if (!decrypted) {
    throw new Error(
      "Failed to decrypt compute result -- the guardian's node public key used may be wrong (see config.guardianNodePubkeys)",
    );
  }
  return new TextDecoder().decode(decrypted);
}
