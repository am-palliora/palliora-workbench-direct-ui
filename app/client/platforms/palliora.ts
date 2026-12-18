"use client";

/**
 * Wires the ported compute/chat pipeline (app/palliora/runChat.ts) into
 * NextChat's own LLMApi contract, so a Palliora model is just another
 * selectable provider in the normal chat UI -- no separate page, no
 * separate flow. chat() pulls the connected wallet identity from
 * identityStore.ts rather than from ChatOptions/access-store, since
 * there's no API-key concept here: the "credential" is a wallet
 * signature, established once via the Connect Wallet control, not a
 * per-request header.
 */
import { ChatOptions, LLMApi, LLMModel, LLMUsage, SpeechOptions } from "../api";
import { getIdentity } from "@/app/palliora/identityStore";
import { ensureSdkInit } from "@/app/palliora/config";
import { runChat } from "@/app/palliora/runChat";
import { loadSettings } from "@/app/palliora/settings";

function flattenContent(content: ChatOptions["messages"][number]["content"]): string {
  if (typeof content === "string") return content;
  return content
    .filter((part) => part.type === "text")
    .map((part) => part.text ?? "")
    .join("\n");
}

export class PallioraApi implements LLMApi {
  async chat(options: ChatOptions) {
    const identity = getIdentity();
    if (!identity) {
      options.onError?.(
        new Error(
          "No wallet connected -- use Connect Wallet (sidebar) before chatting with a Palliora model.",
        ),
      );
      return;
    }

    const controller = new AbortController();
    options.onController?.(controller);

    try {
      options.onUpdate?.("Connecting to the Palliora chain...", "");
      await ensureSdkInit();

      const messages = options.messages.map((m) => ({
        role: m.role,
        content: flattenContent(m.content),
      }));

      const result = await runChat({
        signer: identity.signer,
        encAccount: identity.encAccount,
        model: options.config.model,
        messages,
        settings: loadSettings(),
        onProgress: (line) => options.onUpdate?.(line, ""),
      });

      options.onFinish(result.content, new Response(result.content));
    } catch (err) {
      options.onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async usage(): Promise<LLMUsage> {
    return { used: 0, total: 0 };
  }

  async models(): Promise<LLMModel[]> {
    // The real model list is registered statically in constant.ts's
    // DEFAULT_MODELS (same pattern every other minimal provider here
    // uses) -- this is only for a provider that lists models by calling
    // its own live /models endpoint, which doesn't apply to us.
    return [];
  }

  speech(_options: SpeechOptions): Promise<ArrayBuffer> {
    throw new Error("Speech is not supported by Palliora models.");
  }
}
