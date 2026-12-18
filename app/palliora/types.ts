export interface ManifestArtefact {
  programContractId: string;
  url: string;
  cipher: "Plaintext" | "ThresholdHybrid";
  modelSlug?: string;
}

export interface GuardianGroupInfo {
  groupId: string;
  groupPk: string;
  tauParams: string;
  aggKey: string;
  guardians: string[];
}

export interface Manifest {
  artefacts: Record<string, ManifestArtefact>;
  guardianGroup: GuardianGroupInfo;
}
