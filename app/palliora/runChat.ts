/**
 * Chat-completion orchestration -- ported from palliora-workbench-
 * adapter's src/index.ts /v1/chat/completions handler (the model-dispatch
 * + tool-calling-round loop specifically; the HTTP-request plumbing
 * around it doesn't apply here). Three model sources, in the same
 * priority order as the adapter: Palliora-native (guardian's own ollama,
 * no artefact) -> OpenRouter (per-model artefact, none published in our
 * manifest.json yet) -> llm-proxy/OpenAI (generic pass-through artefact,
 * using the caller's OWN key from settings.ts, never a server-held one).
 */
import {
  getApi,
  formatPaliAmount,
  toAtomicPaliAmount,
  type KeyringPair,
} from "@palliora.org/chainsdk";
import { config, manifest } from "./config";
import { selectGuardian } from "./guardian";
import {
  callArtefact,
  callNativeInference,
  callNativeInferenceTee,
  callTeeAttestationDemo,
  type ProgressFn,
} from "./computeCall";
import { runToolCall } from "./tools/dispatch";
import { enabledToolSchemas } from "./tools/registry";
import type { UserSettings } from "./settings";
import { contractLink } from "./provenanceLinks";

export interface TurnRecord {
  agreementId: string;
  submitBlock: number;
  submitTxHash: string;
  artefact?: string;
  programContractId?: string;
  inputAgreementId?: string;
  /** The caller's own copy of what was sent, secrets already redacted -- only ever shown to the same browser that sent it. */
  plaintextInput?: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
  tool_calls?: any[];
}

export interface RunChatResult {
  content: string;
  turnRecords: TurnRecord[];
}

const MAX_TOOL_ROUNDS = 5;
const LOW_BALANCE_THRESHOLD_PALI = "0.5";

// This is the derived Substrate signer address -- distinct from the
// connected wallet's own Ethereum address -- so it must be spelled out
// here: there's nowhere else in the UI a user could find out which
// address actually needs PALI.
function lowBalanceMessage(signerAddress: string): string {
  return `Your wallet's PALI balance is too low to run a chain-backed compute call. Fund this address (or redeem a coupon) and try again: ${signerAddress}`;
}

// Adapter-parity chat command: free, instant, never touches the LLM or
// any compute artefact (ported from palliora-workbench-adapter's
// matchesCommand + buildBalanceReply in src/index.ts).
function matchesCommand(messages: ChatMessage[], command: string): boolean {
  const last = messages[messages.length - 1];
  return (
    last?.role === "user" &&
    typeof last.content === "string" &&
    last.content.trim().toLowerCase() === command
  );
}

async function buildBalanceReply(signer: KeyringPair): Promise<string> {
  const api = await getApi();
  if (!api) throw new Error("Palliora API not connected");
  const info = await api.query.system.account(signer.address);
  const free = BigInt((info as any).data.free.toString());
  return `**Balance**: ${formatPaliAmount(free)}\n\n\`${signer.address}\``;
}

// Ported from the adapter's auto-appended provenance links -- there, a
// link hit a server endpoint (`/v1/provenance/:turnId`) that re-derived
// the full fee breakdown from chain history, including the submit
// extrinsic's own block+index. There's no server here, and TurnRecord
// doesn't carry an extrinsic index today, so this links only to each
// step's compute agreement itself (contractLink) -- still a real,
// independently-verifiable on-chain link per step, just not the fuller
// fee-accounting report the adapter builds.
function renderProvenanceSection(turnRecords: TurnRecord[]): string {
  if (turnRecords.length === 0) return "";
  const lines = turnRecords.map((record, i) => {
    const label = record.artefact ? ` (${record.artefact})` : "";
    return `${i + 1}. [Agreement](${contractLink(record.agreementId)})${label}`;
  });
  return `\n\n---\n**Provenance** (${turnRecords.length} on-chain step${turnRecords.length === 1 ? "" : "s"}):\n${lines.join("\n")}`;
}

// Serializes chain calls per signer address within this one browser tab --
// polkadot-js's automatic nonce management doesn't safely handle two
// concurrent signAndSend calls for the same account (confirmed live by
// palliora-workbench-adapter, the server-side equivalent of this same
// problem). A single tab only ever has one in-flight turn in practice,
// but two tabs open with the same wallet is a real case this still guards.
const signerLocks = new Map<string, Promise<unknown>>();
function withSignerLock<T>(address: string, fn: () => Promise<T>): Promise<T> {
  const prev = signerLocks.get(address) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  signerLocks.set(
    address,
    run.catch(() => {}),
  );
  return run;
}

function resolveModelArtefactKey(
  requestedModel: string | undefined,
): string | null {
  if (!requestedModel) return null;
  for (const [key, artefact] of Object.entries(manifest.artefacts)) {
    if (artefact.modelSlug === requestedModel) return key;
  }
  return null;
}

export interface RunChatParams {
  signer: KeyringPair;
  encAccount: KeyringPair;
  model: string;
  messages: ChatMessage[];
  settings: UserSettings;
  onProgress?: ProgressFn;
}

export async function runChat({
  signer,
  encAccount,
  model,
  messages: incomingMessages,
  settings,
  onProgress,
}: RunChatParams): Promise<RunChatResult> {
  const api = await getApi();
  if (!api) throw new Error("Palliora API not connected");

  // /balance is a direct chain read -- answered before the low-balance
  // gate below, since that's exactly what a low/zero balance needs to
  // check in the first place.
  if (matchesCommand(incomingMessages, "/balance")) {
    return { content: await buildBalanceReply(signer), turnRecords: [] };
  }

  if (matchesCommand(incomingMessages, "/help")) {
    return {
      content:
        "**Available commands**\n\n- `/balance` -- show your PALI balance\n- `/help` -- show this message\n\nEvery other message is sent to the model as a normal chat message. Each chain-backed reply includes a **Provenance** section at the bottom, linking to the on-chain compute agreement for every step taken.",
      turnRecords: [],
    };
  }

  const info = await api.query.system.account(signer.address);
  const freeAtomic = BigInt((info as any).data.free.toString());
  const thresholdAtomic = toAtomicPaliAmount(LOW_BALANCE_THRESHOLD_PALI);
  if (freeAtomic < thresholdAtomic) {
    return { content: lowBalanceMessage(signer.address), turnRecords: [] };
  }

  const guardian = await selectGuardian();
  const tools = enabledToolSchemas();
  const turnRecords: TurnRecord[] = [];

  const messages = [...incomingMessages];
  let providerResponse: any = null;

  const isTeeModel =
    typeof model === "string" &&
    model.endsWith(config.teeModelSuffix) &&
    config.nativeModels.includes(model.slice(0, -config.teeModelSuffix.length));
  const baseModel = isTeeModel
    ? model.slice(0, -config.teeModelSuffix.length)
    : model;
  const isNativeModel =
    typeof baseModel === "string" && config.nativeModels.includes(baseModel);
  const openRouterArtefactKey = resolveModelArtefactKey(model);

  await withSignerLock(signer.address, async () => {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      // ollama rejects tool-calling outright for small native models
      // ("does not support tools", a 400 from ollama itself) -- native
      // dispatch must never send `tools` at all.
      const body = {
        model: isNativeModel ? baseModel : settings.openaiModel,
        messages,
        stream: false,
        ...(tools.length && !isNativeModel ? { tools } : {}),
      };

      let result;
      let artefactKey: string;
      let plaintextInputRedacted: string;

      if (isNativeModel) {
        const llmPayload = JSON.stringify(body);
        artefactKey = model;
        plaintextInputRedacted = llmPayload;
        onProgress?.(
          round === 0
            ? `Thinking with ${model}...`
            : `Reviewing the results with ${model}...`,
        );
        result = isTeeModel
          ? await callNativeInferenceTee(
              signer,
              encAccount,
              config.teeGuardian,
              llmPayload,
              onProgress,
            )
          : await callNativeInference(
              signer,
              encAccount,
              guardian,
              llmPayload,
              onProgress,
            );
        if (isTeeModel) {
          try {
            const demo = await callTeeAttestationDemo(
              signer,
              config.teeGuardian,
              onProgress,
            );
            turnRecords.push({
              agreementId: demo.agreementId,
              submitBlock: demo.submitBlock,
              submitTxHash: demo.submitTxHash,
              artefact: "tee-attestation-demo",
              plaintextInput: `Demo container run (${config.teeWorkloadImage}) to capture real TEE attestation evidence for this guardian -- not bound to the inference answer above.`,
            });
          } catch (err) {
            console.error(
              "[runChat] TEE attestation demo step failed (non-fatal):",
              err instanceof Error ? err.message : err,
            );
          }
        }
      } else {
        if (!settings.openRouterApiKey && !settings.openaiApiKey) {
          throw new Error(
            "No LLM API key configured -- open Settings and add an OpenRouter or OpenAI-compatible API key, or pick a Palliora-native model instead.",
          );
        }
        artefactKey = openRouterArtefactKey ?? "llm-proxy";
        const llmPayload = openRouterArtefactKey
          ? JSON.stringify({ apiKey: settings.openRouterApiKey, body })
          : JSON.stringify({
              apiUrl: settings.openaiApiUrl,
              apiKey: settings.openaiApiKey,
              body,
            });
        plaintextInputRedacted = openRouterArtefactKey
          ? JSON.stringify({ apiKey: "[redacted]", body })
          : JSON.stringify({
              apiUrl: settings.openaiApiUrl,
              apiKey: "[redacted]",
              body,
            });
        onProgress?.(
          round === 0
            ? `Thinking with ${model || settings.openaiModel}...`
            : `Reviewing the results with ${model || settings.openaiModel}...`,
        );
        result = await callArtefact(
          signer,
          encAccount,
          guardian,
          artefactKey,
          llmPayload,
          onProgress,
        );
      }

      turnRecords.push({
        agreementId: result.agreementId,
        submitBlock: result.submitBlock,
        submitTxHash: result.submitTxHash,
        programContractId: result.programContractId,
        artefact: artefactKey,
        plaintextInput: plaintextInputRedacted,
      });

      try {
        providerResponse = JSON.parse(result.content);
      } catch {
        throw new Error(
          isNativeModel
            ? `The Palliora-native model returned an unreadable response instead of a normal reply -- this is usually transient, please try again. (raw: ${result.content.slice(
                0,
                200,
              )})`
            : `The selected model is temporarily unavailable -- this is usually transient, please try again or pick a different model.`,
        );
      }

      const assistantMessage = providerResponse.choices?.[0]?.message;
      const toolCalls = assistantMessage?.tool_calls;

      if (!toolCalls || toolCalls.length === 0) {
        break; // final answer -- no more tool calls requested
      }

      messages.push(assistantMessage);
      for (const call of toolCalls) {
        onProgress?.(`Using the ${call.function.name} tool...`);
        const outcome = await runToolCall(
          signer,
          encAccount,
          guardian,
          {
            id: call.id,
            name: call.function.name,
            arguments: call.function.arguments,
          },
          onProgress,
        );
        if (
          outcome.agreementId &&
          outcome.submitBlock !== null &&
          outcome.submitTxHash
        ) {
          turnRecords.push({
            agreementId: outcome.agreementId,
            submitBlock: outcome.submitBlock,
            submitTxHash: outcome.submitTxHash,
            programContractId: outcome.programContractId ?? undefined,
            inputAgreementId: outcome.inputAgreementId ?? undefined,
            artefact: outcome.artefact ?? undefined,
            plaintextInput: outcome.plaintextInput ?? undefined,
          });
        }
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: outcome.content,
        });
      }
    }
  });

  const finalContent = providerResponse?.choices?.[0]?.message?.content ?? "";
  return {
    content: finalContent + renderProvenanceSection(turnRecords),
    turnRecords,
  };
}
