/**
 * Calls a compute artefact and returns its decoded result -- ported
 * near-verbatim from palliora-workbench-adapter's src/computeCall.ts.
 * `signer`/`encAccount` are our own wallet-derived keypairs (see
 * wallet.ts), never server-resolved ones -- this file was already pure
 * chain logic taking those as explicit params, so porting it is just a
 * change of caller, not a redesign. Two changes from the original:
 * `hexToBytes` and the TEE-plaintext decode use chainsdk's own
 * hexToUint8Array + TextDecoder instead of Node's Buffer, which doesn't
 * exist in a browser bundle.
 *
 * Always a fresh Active agreement, never Subscription+invoke (a second
 * invoke on a stored-program Subscription is rejected with
 * AgreementNotFound -- confirmed, a hard limit, not a timing issue).
 * Re-registers a fresh program Dormant contract before every call rather
 * than trusting a static programContractId long-term -- a specific
 * program contract can go stale (stop settling) even shortly after
 * publishing, while a brand-new registration against the identical
 * already-hosted tar works immediately.
 *
 * Handles both cipher types declared in manifest.json: Plaintext (a
 * Dormant input registered then referenced) and ThresholdHybrid
 * (payload encrypted to the guardian group, submitted Inline). Every
 * call uses an AsymmetricHybrid result cipher -- storedCompute() and
 * inferenceCompute() both hardcode their own result cipher internally
 * with no override param, so every call site here hand-builds its own
 * createAgreement() instead of using those convenience wrappers.
 */
import {
  dataContract,
  createAgreement,
  buildFee,
  buildComputeMetadata,
  estimateMinFee,
  fromAtomicPaliAmount,
  getApi,
  scanForBlockEvent,
  fetchAndDecodeExtrinsic,
  generateRandomBytes,
  hexToUint8Array,
  type KeyringPair,
} from "@palliora.org/chainsdk";
import { config, manifest } from "./config";
import { encryptForGroup } from "./threshold";
import {
  resolveGuardianNodePubkey,
  buildResultCipher,
  decryptResult,
} from "./resultCipher";

/** Fired at most twice per compute call (submit, settle). Never thrown from; callers don't await it. */
export type ProgressFn = (line: string) => void;

async function refreshProgramContract(
  signer: KeyringPair,
  guardian: string,
  key: string,
  url: string,
): Promise<string> {
  const stored = await dataContract(
    {
      url,
      guardians: [guardian],
      fee: { amount: config.storeUsagePrice, computeRate: "0" },
      metadata: {
        name: key,
        description: `Fresh registration for ${key}`,
        storeType: "Executable",
      },
    },
    signer,
  );
  if (!stored.agreementId) {
    throw new Error(
      `Fresh program registration for "${key}" did not emit AgreementCreated`,
    );
  }
  return stored.agreementId;
}

export interface ComputeCallResult {
  agreementId: string;
  submitBlock: number;
  submitTxHash: string;
  settleBlock: number;
  content: string;
  /** The FRESH program contract this specific call actually referenced. Absent for native inference. */
  programContractId?: string;
  /** Plaintext-cipher calls only -- the Dormant "Dataset" contract holding this call's input. */
  inputAgreementId?: string;
}

function hexToBytes(raw: unknown): Uint8Array {
  if (typeof raw === "string" && /^0x[0-9a-f]+$/i.test(raw)) {
    // hexToUint8Array's TYPE declares its param as `0x${string}`, but the
    // actual implementation requires bare hex with no prefix (see
    // threshold.ts's doc comment for the full writeup of this real SDK
    // type/runtime mismatch) -- strip it, don't pass raw through.
    return hexToUint8Array(raw.slice(2) as `0x${string}`);
  }
  return new Uint8Array();
}

async function pollResult(
  api: any,
  agreementId: string,
  fromBlock: number,
  encAccount: KeyringPair,
  nodePubKey: Uint8Array,
): Promise<{ settleBlock: number; content: string }> {
  const match = await scanForBlockEvent(
    api,
    {
      predicate: async (block: any, _e: any, phase: any) => {
        if (!block || !phase.isApplyExtrinsic) return false;
        const ext = block.block.extrinsics[phase.asApplyExtrinsic.toNumber()];
        if (
          ext?.method?.section?.toLowerCase() !== "compute" ||
          ext?.method?.method?.toLowerCase() !== "result"
        )
          return false;
        return ext.method.args[0]?.toHex?.() === agreementId;
      },
    },
    fromBlock,
    config.resultTimeoutBlocks,
  );
  const { decoded } = await fetchAndDecodeExtrinsic(
    match.blockNumber,
    match.extrinsicIndex ?? 0,
  );
  const method = decoded.method as any;
  const resultCiphertext = hexToBytes(
    method.args.contract?.compute?.input?.Inline?.data,
  );
  const resultNonce = hexToBytes(
    method.args.contract?.compute?.cipher?.AsymmetricHybrid?.symmetricParams
      ?.ChaCha20Poly1305?.nonce,
  );
  const content = decryptResult(
    resultCiphertext,
    resultNonce,
    encAccount,
    nodePubKey,
  );
  return { settleBlock: match.blockNumber, content };
}

/** Calls an artefact whose input carries no secret -- Plaintext input cipher, Dormant input registered then referenced -- but the RESULT is still AsymmetricHybrid-encrypted. */
async function callPlaintextArtefact(
  signer: KeyringPair,
  encAccount: KeyringPair,
  guardian: string,
  programContractId: string,
  payload: string,
  onProgress?: ProgressFn,
): Promise<ComputeCallResult> {
  const api = await getApi();
  const input = await dataContract(
    {
      data: payload,
      guardians: [guardian],
      fee: { amount: config.storeUsagePrice, computeRate: "0" },
      metadata: {
        name: "workbench-call-input",
        description: "Workbench tool/LLM call input",
        storeType: "Dataset",
      },
    },
    signer,
  );
  if (!input.agreementId) {
    throw new Error("Input Dormant contract did not emit AgreementCreated");
  }

  const nodePubKey = await resolveGuardianNodePubkey(guardian);
  const resultNonce = generateRandomBytes(12);
  const resultCipher = buildResultCipher(
    encAccount.publicKey,
    nodePubKey,
    resultNonce,
  );

  const floor = await estimateMinFee({
    computeRate: config.computeRate,
    inputContractId: input.agreementId,
  });
  const amount = fromAtomicPaliAmount(floor.minFee * 4n);
  const computeStep = {
    cipher: "Plaintext",
    computerIndices: [0],
    ...buildFee({ amount, computeRate: config.computeRate }),
    deadline: 0,
    confidentiality: { Trusted: 0 },
    feeFunction: null,
    input: { ContractId: { id: input.agreementId } },
    program: { ContractId: { id: programContractId } },
    metadata: buildComputeMetadata({
      name: "workbench-call",
      description: "Workbench tool/LLM call",
      storeType: "Other",
    }),
  };
  const run = await createAgreement(
    {
      contractType: "Active",
      guardians: [guardian],
      preCheck: null,
      compute: computeStep,
      postCheck: null,
      resultCipher,
    } as any,
    signer,
  );
  if (!run.agreementId) {
    throw new Error(
      "createAgreement did not emit AgreementCreated -- guardian rejected the offer",
    );
  }

  onProgress?.("Waiting for the guardian network to respond...");
  const { settleBlock, content } = await pollResult(
    api,
    run.agreementId,
    run.blockNumber + 1,
    encAccount,
    nodePubKey,
  );
  onProgress?.("Got a response, decrypting it...");
  return {
    agreementId: run.agreementId,
    submitBlock: run.blockNumber,
    submitTxHash: run.hash,
    settleBlock,
    content,
    programContractId,
    inputAgreementId: input.agreementId,
  };
}

/** Calls an artefact whose input carries a real secret -- ThresholdHybrid input cipher, hand-built Active agreement, AsymmetricHybrid result cipher. */
async function callThresholdArtefact(
  signer: KeyringPair,
  encAccount: KeyringPair,
  programContractId: string,
  payload: string,
  onProgress?: ProgressFn,
): Promise<ComputeCallResult> {
  const api = await getApi();
  const group = manifest.guardianGroup;
  const { cipher, ciphertext } = encryptForGroup(payload, group);

  const nodePubKey = await resolveGuardianNodePubkey(group.guardians[0]);
  const resultNonce = generateRandomBytes(12);
  const resultCipher = buildResultCipher(
    encAccount.publicKey,
    nodePubKey,
    resultNonce,
  );

  const computeStep = {
    cipher,
    computerIndices: group.guardians.map((_, i) => i),
    ...buildFee({ amount: "0.3", computeRate: config.computeRate }),
    deadline: 0,
    confidentiality: { Trusted: 0 },
    feeFunction: null,
    input: { Inline: { data: ciphertext } },
    program: { ContractId: { id: programContractId } },
    metadata: buildComputeMetadata({
      name: "workbench-llm-call",
      description: "Workbench LLM call (threshold-encrypted)",
      storeType: "Other",
    }),
  };

  const run = await createAgreement(
    {
      contractType: "Active",
      guardians: group.guardians,
      preCheck: null,
      compute: computeStep,
      postCheck: null,
      resultCipher,
    } as any,
    signer,
  );
  if (!run.agreementId) {
    throw new Error(
      "createAgreement did not emit AgreementCreated -- a guardian rejected the offer",
    );
  }

  onProgress?.("Waiting for the guardian network to respond...");
  const { settleBlock, content } = await pollResult(
    api,
    run.agreementId,
    run.blockNumber + 1,
    encAccount,
    nodePubKey,
  );
  onProgress?.("Got a response, decrypting it...");
  return {
    agreementId: run.agreementId,
    submitBlock: run.blockNumber,
    submitTxHash: run.hash,
    settleBlock,
    content,
    programContractId,
  };
}

/**
 * Calls a guardian's own locally-hosted ollama directly via chainsdk's
 * native NativeExecute:Inference compute program -- no artefact, no
 * Docker image, no external API at all. Input stays Plaintext cipher
 * (there's no secret to protect -- the guardian IS the model host), but
 * the result is still AsymmetricHybrid-encrypted.
 */
export async function callNativeInference(
  signer: KeyringPair,
  encAccount: KeyringPair,
  guardian: string,
  payload: string,
  onProgress?: ProgressFn,
): Promise<ComputeCallResult> {
  const api = await getApi();
  const nodePubKey = await resolveGuardianNodePubkey(guardian);
  const resultNonce = generateRandomBytes(12);
  const resultCipher = buildResultCipher(
    encAccount.publicKey,
    nodePubKey,
    resultNonce,
  );

  const computeStep = {
    cipher: "Plaintext",
    computerIndices: [0],
    ...buildFee({
      amount: config.storeUsagePrice,
      computeRate: config.computeRate,
    }),
    deadline: 0,
    confidentiality: { Trusted: 0 },
    feeFunction: null,
    input: { Inline: { data: Array.from(new TextEncoder().encode(payload)) } },
    program: { NativeExecute: "Inference" },
  };
  const run = await createAgreement(
    {
      contractType: "Active",
      guardians: [guardian],
      preCheck: null,
      compute: computeStep,
      postCheck: null,
      resultCipher,
    } as any,
    signer,
  );
  if (!run.agreementId) {
    throw new Error(
      "createAgreement did not emit AgreementCreated -- a guardian rejected the offer",
    );
  }

  onProgress?.("Waiting for the guardian network to respond...");
  const { settleBlock, content } = await pollResult(
    api,
    run.agreementId,
    run.blockNumber + 1,
    encAccount,
    nodePubKey,
  );
  onProgress?.("Got a response, decrypting it...");
  return {
    agreementId: run.agreementId,
    submitBlock: run.blockNumber,
    submitTxHash: run.hash,
    settleBlock,
    content,
  };
}

/** Reads a settled agreement's result straight off the compute.result extrinsic's Inline input, no decryption at all. Only used by callNativeInferenceTee. */
async function pollPlaintextResult(
  api: any,
  agreementId: string,
  fromBlock: number,
): Promise<{ settleBlock: number; content: string }> {
  const match = await scanForBlockEvent(
    api,
    {
      predicate: async (block: any, _e: any, phase: any) => {
        if (!block || !phase.isApplyExtrinsic) return false;
        const ext = block.block.extrinsics[phase.asApplyExtrinsic.toNumber()];
        if (
          ext?.method?.section?.toLowerCase() !== "compute" ||
          ext?.method?.method?.toLowerCase() !== "result"
        )
          return false;
        return ext.method.args[0]?.toHex?.() === agreementId;
      },
    },
    fromBlock,
    config.resultTimeoutBlocks,
  );
  const { decoded } = await fetchAndDecodeExtrinsic(
    match.blockNumber,
    match.extrinsicIndex ?? 0,
  );
  const method = decoded.method as any;
  const inline = method.args.contract?.compute?.input?.Inline?.data;
  const bytes =
    typeof inline === "string"
      ? hexToBytes(inline)
      : Uint8Array.from((inline ?? []).map(Number));
  const content = new TextDecoder().decode(bytes);
  return { settleBlock: match.blockNumber, content };
}

/**
 * Same shape as callNativeInference, but requests TEE confidentiality.
 * resultCipher is Plaintext here, not AsymmetricHybrid -- this TEE
 * guardian's result-encryption node pubkey isn't the shared fallback key
 * (no on-chain discovery for a guardian's actual key exists at all, a
 * known pre-existing gap). `encAccount` is accepted for call-site
 * signature parity with the other call* functions but genuinely unused.
 */
export async function callNativeInferenceTee(
  signer: KeyringPair,
  _encAccount: KeyringPair,
  guardian: string,
  payload: string,
  onProgress?: ProgressFn,
): Promise<ComputeCallResult> {
  const api = await getApi();

  const computeStep = {
    cipher: "Plaintext",
    computerIndices: [0],
    ...buildFee({
      amount: config.storeUsagePrice,
      computeRate: config.computeRate,
    }),
    deadline: 0,
    confidentiality: "TEE",
    feeFunction: null,
    input: { Inline: { data: Array.from(new TextEncoder().encode(payload)) } },
    program: { NativeExecute: "Inference" },
  };
  const run = await createAgreement(
    {
      contractType: "Active",
      guardians: [guardian],
      preCheck: null,
      compute: computeStep,
      postCheck: null,
      resultCipher: "Plaintext",
    } as any,
    signer,
  );
  if (!run.agreementId) {
    throw new Error(
      "createAgreement did not emit AgreementCreated -- a guardian rejected the offer",
    );
  }

  onProgress?.("Waiting for the TEE guardian to respond...");
  const { settleBlock, content } = await pollPlaintextResult(
    api,
    run.agreementId,
    run.blockNumber + 1,
  );
  onProgress?.("Got a response...");
  return {
    agreementId: run.agreementId,
    submitBlock: run.blockNumber,
    submitTxHash: run.hash,
    settleBlock,
    content,
  };
}

/**
 * Runs a SEPARATE, tiny container-job agreement purely to produce a
 * real, verified TEE attestation document -- not bound to the inference
 * answer from callNativeInferenceTee, which the orchestrator never
 * attests. A container job DOES get a real post_check run and a real,
 * fully-verified attestation document attached.
 */
export async function callTeeAttestationDemo(
  signer: KeyringPair,
  guardian: string,
  onProgress?: ProgressFn,
): Promise<ComputeCallResult> {
  const api = await getApi();

  const computeStep = {
    cipher: "Plaintext",
    computerIndices: [0],
    ...buildFee({
      amount: config.teeAttestationFeePali,
      computeRate: config.computeRate,
    }),
    deadline: 0,
    confidentiality: "TEE",
    feeFunction: null,
    programEnv: null,
    input: {
      Inline: { data: Array.from(new TextEncoder().encode("palliora")) },
    },
    program: {
      Inline: {
        data: Array.from(new TextEncoder().encode(config.teeWorkloadImage)),
      },
    },
    metadata: null,
  };
  const postCheckStep = {
    cipher: "Plaintext",
    computerIndices: [0],
    fees: 0,
    computeRate: 0,
    deadline: 0,
    confidentiality: "TEE",
    feeFunction: null,
    programEnv: null,
    input: "Null",
    program: {
      Inline: {
        data: Array.from(new TextEncoder().encode(config.teeVerifierImage)),
      },
    },
    metadata: null,
  };
  const run = await createAgreement(
    {
      contractType: "Active",
      guardians: [guardian],
      preCheck: null,
      compute: computeStep,
      postCheck: postCheckStep,
      resultCipher: "Plaintext",
    } as any,
    signer,
  );
  if (!run.agreementId) {
    throw new Error(
      "createAgreement did not emit AgreementCreated -- a guardian rejected the offer",
    );
  }

  onProgress?.("Capturing TEE attestation evidence...");
  const { settleBlock, content } = await pollPlaintextResult(
    api,
    run.agreementId,
    run.blockNumber + 1,
  );
  return {
    agreementId: run.agreementId,
    submitBlock: run.blockNumber,
    submitTxHash: run.hash,
    settleBlock,
    content,
  };
}

/** Calls the artefact registered under `key` in manifest.json with `payload` (a JSON string), dispatching on its declared cipher. */
export async function callArtefact(
  signer: KeyringPair,
  encAccount: KeyringPair,
  guardian: string,
  key: string,
  payload: string,
  onProgress?: ProgressFn,
): Promise<ComputeCallResult> {
  const artefact = manifest.artefacts[key];
  if (!artefact) {
    throw new Error(`No artefact registered for key "${key}" in manifest.json`);
  }

  const programContractId = await refreshProgramContract(
    signer,
    guardian,
    key,
    artefact.url,
  );

  if (artefact.cipher === "ThresholdHybrid") {
    return callThresholdArtefact(
      signer,
      encAccount,
      programContractId,
      payload,
      onProgress,
    );
  }
  return callPlaintextArtefact(
    signer,
    encAccount,
    guardian,
    programContractId,
    payload,
    onProgress,
  );
}
