import "server-only";

import { readReferenceMaps_ } from "@/lib/greige-reference";
import type { MasterDataViewState } from "@/lib/master-data-types";

export async function loadMasterDataView_(): Promise<MasterDataViewState> {
  try {
    const reference = await readReferenceMaps_();
    return {
      status: "SUCCESS",
      parties: reference.parties,
      partyPackMap: reference.partyPackMap,
      qualities: reference.qualities,
      greigeQualities: reference.greigeQualities,
      merchantMap: reference.merchantMap,
    };
  } catch (error) {
    console.error("Could not load Reference master data.", error);
    return {
      status: "ERROR",
      message: "Reference data could not be loaded. Confirm the Reference sheet is available and try again.",
      parties: [],
      partyPackMap: {},
      qualities: [],
      greigeQualities: [],
      merchantMap: {},
    };
  }
}
