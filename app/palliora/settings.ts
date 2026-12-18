/**
 * Real upstream LLM credentials, entered by the end user and stored only
 * in this browser's localStorage -- never baked into the build. Same
 * pattern already proven in palliora-gatekeeper-poc-ui's settings.ts:
 * there is no backend here to keep a secret from the visitor, so the
 * only safe place for one is the visitor's own browser storage, filled
 * in by that same visitor.
 *
 * openaiApiKey/openRouterApiKey end up embedded in a ThresholdHybrid-
 * encrypted payload sent to the llm-proxy artefact (see computeCall.ts) --
 * confirmed from palliora-workbench-adapter's own src/index.ts that this
 * is exactly how it already works there too (the artefact program never
 * holds a shared key; the caller's key travels in the encrypted payload
 * every time). Moving where that key is SOURCED from (server env ->
 * browser localStorage) changes nothing about the on-chain trust model.
 */
const STORAGE_KEY = "palliora-workbench-direct:settings:v1";

export interface UserSettings {
  openaiApiUrl: string;
  openaiApiKey: string;
  openaiModel: string;
  openRouterApiKey: string;
}

const DEFAULTS: UserSettings = {
  openaiApiUrl: "https://api.openai.com/v1/chat/completions",
  openaiApiKey: "",
  openaiModel: "gpt-4.1-nano",
  openRouterApiKey: "",
};

export function loadSettings(): UserSettings {
  if (typeof window === "undefined") return { ...DEFAULTS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings: UserSettings): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

/** True once there's at least one usable LLM path -- an OpenRouter key, or a full OpenAI-compatible endpoint+key. Native (Palliora-hosted ollama) models need neither. */
export function hasUpstreamLlmConfigured(settings: UserSettings): boolean {
  return !!settings.openRouterApiKey || !!settings.openaiApiKey;
}
