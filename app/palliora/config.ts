/**
 * Static, secret-free chain config -- the browser-safe subset of
 * palliora-workbench-adapter's src/config.ts. Everything here is public
 * chain parameters or published-artefact metadata, safe to ship in the
 * bundle. Deliberately NOT ported from there:
 *
 * - openaiApiKey / openRouterApiKey / openaiApiUrl / openaiModel: real
 *   upstream LLM credentials -- sourced from the Settings panel's
 *   localStorage instead (see settings.ts), never baked into a build,
 *   same pattern already proven in palliora-gatekeeper-poc-ui.
 * - funderSignerUri / autoFundWhitelistEmails / newIdentityFundingAmountPali
 *   / fundingTimeoutMs / lowBalanceThresholdPali: all about a SERVER
 *   custodying a funder account to auto-fund new users' identities. No
 *   such custody exists in this no-middleware app -- each user brings
 *   their own funded wallet, or redeems a bearer-account coupon (see the
 *   coupon design in the plan).
 * - magicSecretKey: Magic's server-side Admin SDK key, for verifying DID
 *   tokens server-side. Confirmed unneeded by direct research into
 *   Magic's actual client SDK -- magic.rpcProvider works as a drop-in
 *   EIP-1193 provider with no backend at all.
 * - identityEncryptionKey / identityDbUrl / tokenDbUrl / openWebUiUrl /
 *   adapterPublicUrl / openWebUiContainerName: server-side identity
 *   custody and Open WebUI/Docker specifics, none of which apply here --
 *   the wallet itself IS the identity (see wallet.ts).
 */
import manifestJson from "./manifest.json";
import type { Manifest } from "./types";

export const manifest: Manifest = manifestJson as Manifest;

export const config = {
  pallioraWs: "wss://staging.manas-rpc.palliora.org",
  storeUsagePrice: "0.05",
  computeRate: "0.00001",
  resultTimeoutBlocks: 300,
  // No on-chain discovery API exists for a guardian's result-encryption
  // node pubkey (confirmed, an org-wide gap) -- resultCipher.ts tries an
  // on-chain lookup first and falls back to a hardcoded devnet example
  // key (confirmed correct for staging) if this map doesn't have an
  // entry for the guardian being called.
  guardianNodePubkeys: {} as Record<string, string>,
  nativeModels: ["deepseek-r1:1.5b", "gemma3:1b", "llama3.2:1b", "qwen3:0.6b"],
  teeModelSuffix: " (TEE)",
  teeGuardian: "5DCdsRMqSZJzDCJEs4ydMP4JoQxbZhZDavMtNVt1pi3KpaUs",
  teeVerifierImage: "docker.io/ujjwalpal/attestation-verifier:0.1.0",
  teeWorkloadImage: "docker.io/library/hello-world:latest",
  teeAttestationFeePali: "1",
  toolsEnabled: ["web_search", "web_fetch", "calculator", "current_time"],
  webSearchUrl: "https://html.duckduckgo.com/html/?q={{query}}",
  explorerBaseUrl: "https://staging.manas.palliora.org",
  explorerTransactionPath: "/transactions/{{block}}-{{index}}",
  explorerAccountPath: "/addresses/{{address}}",
  explorerContractPath: "/compute-contract/{{id}}",
  explorerArtefactPath: "/compute-artefact/{{id}}",
  explorerDataPath: "/data/{{id}}",
  explorerGuardianPath: "/guardians/{{address}}",
  indexerApiUrl: "https://staging.manas.palliora.org/indexer-proxy",
};

let initPromise: Promise<void> | null = null;

/** Lazily initializes chainsdk once per page load -- same guard shape as palliora-gatekeeper-poc-ui's ensureSdkInit(). */
export async function ensureSdkInit(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      const { init, getApi } = await import("@palliora.org/chainsdk");
      init({
        pallioraWs: config.pallioraWs,
        pallioraRpcUrl: config.pallioraWs,
        authServiceUrl: "",
        awsRegion: "",
        awsS3Bucket: "",
      });
      const api = await getApi();
      if (!api) throw new Error("Failed to connect to the Palliora chain");
      await api.isReady;
    })();
  }
  await initPromise;
}
