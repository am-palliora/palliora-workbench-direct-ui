/** Ported verbatim from palliora-workbench-adapter's src/tools/dispatch.ts -- already backend-free, takes signer/encAccount/guardian as explicit params. */
import type { KeyringPair } from "@palliora.org/chainsdk";
import {
  callArtefact,
  type ComputeCallResult,
  type ProgressFn,
} from "../computeCall";

export interface ToolCallRequest {
  id: string;
  name: string;
  arguments: string; // raw JSON string, as OpenAI's tool_calls shape provides it
}

export interface ToolCallOutcome {
  content: string;
  agreementId: string | null;
  submitBlock: number | null;
  submitTxHash: string | null;
  programContractId: string | null;
  inputAgreementId: string | null;
  artefact: string | null;
  /** The exact payload sent -- every tool call's input is Plaintext-cipher (never a secret), so this is always safe to show. */
  plaintextInput: string | null;
}

function toOutcome(
  result: ComputeCallResult,
  artefact: string,
  payload: string,
): ToolCallOutcome {
  return {
    content: result.content,
    agreementId: result.agreementId,
    submitBlock: result.submitBlock,
    submitTxHash: result.submitTxHash,
    programContractId: result.programContractId ?? null,
    inputAgreementId: result.inputAgreementId ?? null,
    artefact,
    plaintextInput: payload,
  };
}

/** Which artefact backs which tool is config-driven (manifest.json + config.toolsEnabled), not hardcoded. */
export async function runToolCall(
  signer: KeyringPair,
  encAccount: KeyringPair,
  guardian: string,
  call: ToolCallRequest,
  onProgress?: ProgressFn,
): Promise<ToolCallOutcome> {
  const args = JSON.parse(call.arguments || "{}");

  switch (call.name) {
    case "web_search": {
      const payload = JSON.stringify({
        query: args.query,
        searchUrl: "https://html.duckduckgo.com/html/?q={{query}}",
      });
      const result = await callArtefact(
        signer,
        encAccount,
        guardian,
        "web-search",
        payload,
        onProgress,
      );
      return toOutcome(result, "web-search", payload);
    }
    case "web_fetch": {
      const payload = JSON.stringify({ url: args.url });
      const result = await callArtefact(
        signer,
        encAccount,
        guardian,
        "web-fetch",
        payload,
        onProgress,
      );
      return toOutcome(result, "web-fetch", payload);
    }
    case "calculator": {
      const payload = JSON.stringify({ expression: args.expression });
      const result = await callArtefact(
        signer,
        encAccount,
        guardian,
        "calculator",
        payload,
        onProgress,
      );
      return toOutcome(result, "calculator", payload);
    }
    case "current_time": {
      const payload = JSON.stringify({ timezone: args.timezone });
      const result = await callArtefact(
        signer,
        encAccount,
        guardian,
        "current-time",
        payload,
        onProgress,
      );
      return toOutcome(result, "current-time", payload);
    }
    case "unit_convert": {
      const payload = JSON.stringify({
        value: args.value,
        from: args.from,
        to: args.to,
      });
      const result = await callArtefact(
        signer,
        encAccount,
        guardian,
        "unit-convert",
        payload,
        onProgress,
      );
      return toOutcome(result, "unit-convert", payload);
    }
    case "random": {
      const payload = JSON.stringify({
        type: args.type,
        min: args.min,
        max: args.max,
      });
      const result = await callArtefact(
        signer,
        encAccount,
        guardian,
        "random",
        payload,
        onProgress,
      );
      return toOutcome(result, "random", payload);
    }
    case "wiki_summary": {
      const payload = JSON.stringify({ title: args.title });
      const result = await callArtefact(
        signer,
        encAccount,
        guardian,
        "wiki-summary",
        payload,
        onProgress,
      );
      return toOutcome(result, "wiki-summary", payload);
    }
    case "weather": {
      const payload = JSON.stringify({ location: args.location });
      const result = await callArtefact(
        signer,
        encAccount,
        guardian,
        "weather",
        payload,
        onProgress,
      );
      return toOutcome(result, "weather", payload);
    }
    case "crypto_price": {
      const payload = JSON.stringify({
        coin: args.coin,
        vsCurrency: args.vsCurrency,
      });
      const result = await callArtefact(
        signer,
        encAccount,
        guardian,
        "crypto-price",
        payload,
        onProgress,
      );
      return toOutcome(result, "crypto-price", payload);
    }
    case "currency_convert": {
      const payload = JSON.stringify({
        amount: args.amount,
        from: args.from,
        to: args.to,
      });
      const result = await callArtefact(
        signer,
        encAccount,
        guardian,
        "currency-convert",
        payload,
        onProgress,
      );
      return toOutcome(result, "currency-convert", payload);
    }
    case "url_shorten": {
      const payload = JSON.stringify({ url: args.url });
      const result = await callArtefact(
        signer,
        encAccount,
        guardian,
        "url-shorten",
        payload,
        onProgress,
      );
      return toOutcome(result, "url-shorten", payload);
    }
    default:
      return {
        content: JSON.stringify({ error: `Unknown tool "${call.name}"` }),
        agreementId: null,
        submitBlock: null,
        submitTxHash: null,
        programContractId: null,
        inputAgreementId: null,
        artefact: null,
        plaintextInput: null,
      };
  }
}
