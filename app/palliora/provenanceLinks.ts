/**
 * Builds explorer hyperlinks from configurable path templates (see
 * config.ts's explorer* fields) -- ported directly from
 * palliora-workbench-adapter's src/provenanceLinks.ts, same config shape,
 * so an explorer URL change is still a config-only fix.
 */
import { config, manifest } from "./config";

function fill(template: string, vars: Record<string, string>): string {
  return Object.entries(vars).reduce(
    (s, [key, value]) => s.replaceAll(`{{${key}}}`, value),
    template,
  );
}

/** block-index pair, NOT a tx hash -- that's the explorer's own confirmed format. */
export function transactionLink(
  blockNumber: number | string,
  extrinsicIndex: number | string,
): string {
  return (
    config.explorerBaseUrl +
    fill(config.explorerTransactionPath, {
      block: String(blockNumber),
      index: String(extrinsicIndex),
    })
  );
}

export function accountLink(address: string): string {
  return (
    config.explorerBaseUrl +
    fill(config.explorerAccountPath, { address })
  );
}

export function guardianLink(address: string): string {
  return (
    config.explorerBaseUrl +
    fill(config.explorerGuardianPath, { address })
  );
}

/** Picks accountLink vs guardianLink automatically -- every submitor/fee-recipient address in this project IS one of manifest.json's guardianGroup.guardians. */
export function addressLink(address: string): string {
  return manifest.guardianGroup.guardians.includes(address)
    ? guardianLink(address)
    : accountLink(address);
}

/** The per-call Active/storedCompute agreement instance. */
export function contractLink(agreementId: string): string {
  return (
    config.explorerBaseUrl +
    fill(config.explorerContractPath, { id: agreementId })
  );
}

/** The published, reusable program (manifest.json's programContractId). */
export function artefactLink(programContractId: string): string {
  return (
    config.explorerBaseUrl +
    fill(config.explorerArtefactPath, { id: programContractId })
  );
}
