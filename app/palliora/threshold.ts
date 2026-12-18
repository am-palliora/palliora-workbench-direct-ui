/**
 * Threshold-encryption helper -- ported near-verbatim from
 * palliora-workbench-adapter's src/threshold.ts. Already backend-free:
 * pure crypto over data the caller already has (the manifest's
 * guardianGroup), no server-side state at all.
 */
import {
  testCrypt,
  gen_stretched_key,
  encrypt,
  hexToUint8Array,
} from "@palliora.org/chainsdk";
import type { GuardianGroupInfo } from "./types";

function stripHex(hex: string): string {
  return hex.startsWith("0x") ? hex.slice(2) : hex;
}

// hexToUint8Array's TYPE declares its param as `0x${string}`, but the
// actual implementation requires bare hex with no prefix -- see
// palliora-workbench-artefacts' LEARNINGS.md for the full writeup of this
// real SDK type/runtime mismatch.
const toHex = (hex: string) => hex as `0x${string}`;

export function encryptForGroup(payload: string, group: GuardianGroupInfo) {
  const { encoded: cyphtxt, ikm } = testCrypt(
    stripHex(group.tauParams),
    stripHex(group.aggKey),
  );
  const symKey = gen_stretched_key(hexToUint8Array(toHex(stripHex(ikm))));
  const { ciphertext, nonce } = encrypt(
    new TextEncoder().encode(payload),
    symKey,
  );

  const cipher = {
    ThresholdHybrid: {
      threshold_params: {
        SilentThreshold: {
          td_params: Array.from(hexToUint8Array(toHex(stripHex(cyphtxt)))),
          pk_bytes: Array.from(hexToUint8Array(toHex(stripHex(group.groupPk)))),
          tau_params: Array.from(
            hexToUint8Array(toHex(stripHex(group.tauParams))),
          ),
        },
      },
      symmetric_params: { ChaCha20Poly1305: { nonce: Array.from(nonce) } },
    },
  };

  return { cipher, ciphertext: Array.from(ciphertext) };
}
