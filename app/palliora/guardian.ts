/** Ported from palliora-workbench-adapter's src/palliora.ts -- only selectGuardian(), the funder/custody pieces there are server-only and out of scope for this no-middleware app (see config.ts's doc comment). */
import { getApi, getGuardianAddress } from "@palliora.org/chainsdk";

export async function selectGuardian(): Promise<string> {
  const api = await getApi();
  if (!api) throw new Error("Palliora API not connected");
  const addresses = (
    await api.query.guardian.guardians()
  ).toHuman() as string[];
  if (addresses?.length) return addresses[0];
  const guardians = await getGuardianAddress();
  if (!guardians?.length) {
    throw new Error(
      "No guardians available on-chain (both lookup paths empty)",
    );
  }
  return guardians[0].address;
}
