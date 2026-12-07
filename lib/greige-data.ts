import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { batchGetRanges_ } from "@/lib/sheets";
import { GREIGE_CACHE_TAG } from "@/lib/cache";
import { getCurrentAccessContext } from "@/lib/access-control";
import { readReferenceMaps_, resolveFinishedQuality_ } from "@/lib/greige-reference";
import { fmtDate_, num_, round2_ } from "@/lib/helpers";
import type {
  AccessRole,
  GreigeBootstrap,
  OpenMillJob,
  OpenWeaverPO,
} from "@/lib/greige-types";

async function getCachedGreigeBootstrap_(email: string, role: AccessRole): Promise<GreigeBootstrap> {
  "use cache";
  cacheLife("minutes");
  cacheTag(GREIGE_CACHE_TAG);

  if (role === "Unauthorized") {
    return {
      status: "ERROR",
      message: "Access Denied: user is not listed in Access_Control.",
      email,
      role,
      openWeaverPOs: [],
      openMillJobs: [],
      mills: [],
      greigeQualities: [],
      qualities: [],
      nextPoNum: "PO-1001",
    };
  }

  const reference = await readReferenceMaps_();
  const [poRows, rmRows, jobRows, inventoryRows] = await batchGetRanges_([
    "RM_PO_Ledger!A1:I",
    "RM_Tracker!A1:I",
    "Job_Work_Ledger!A1:H",
    "Inventory_Tracker!A1:K",
  ]);

  let maxPoSequence = 1000;
  const openWeaverPOs: OpenWeaverPO[] = [];
  for (let index = 1; index < poRows.length; index += 1) {
    const row = poRows[index];
    const poNum = String(row[1] ?? "").trim();
    if (!poNum) continue;
    const sequence = poNum.match(/(\d+)/);
    if (sequence) maxPoSequence = Math.max(maxPoSequence, Number.parseInt(sequence[1], 10));
    const status = String(row[8] ?? "Open").trim();
    const orderedQty = num_(row[4]);
    const receivedQty = num_(row[6]);
    const balance = row[7] !== "" && row[7] !== null && row[7] !== undefined
      ? num_(row[7])
      : Math.max(0, round2_(orderedQty - receivedQty));
    if (status.toLowerCase() === "open" && balance > 0) {
      const quality = String(row[3] ?? "").trim();
      openWeaverPOs.push({
        poNum,
        date: fmtDate_(row[0]),
        weaver: String(row[2] ?? "").trim(),
        quality,
        expectedFg: resolveFinishedQuality_(reference, quality),
        orderedQty: round2_(orderedQty),
        receivedQty: round2_(receivedQty),
        rate: role === "Floor" ? 0 : round2_(num_(row[5])),
        balance: round2_(balance),
      });
    }
  }

  const rmLotMap = new Map<string, { rate: number }>();
  for (let index = 1; index < rmRows.length; index += 1) {
    const rmLotId = String(rmRows[index][1] ?? "").trim();
    if (rmLotId) rmLotMap.set(rmLotId, { rate: num_(rmRows[index][5]) });
  }

  const mills = new Set<string>(["Chinco Silk Mills"]);
  const openMillJobs: OpenMillJob[] = [];
  for (let index = 1; index < jobRows.length; index += 1) {
    const row = jobRows[index];
    const mill = String(row[1] ?? "").trim();
    const rmLotId = String(row[2] ?? "").trim();
    const status = String(row[7] ?? "").trim();
    if (mill) mills.add(mill);
    if (rmLotId && status.toLowerCase() === "pending") {
      openMillJobs.push({
        issueDate: fmtDate_(row[0]),
        mill,
        rmLotId,
        greigeMtrs: round2_(num_(row[3])),
        fgQuality: resolveFinishedQuality_(reference, row[4]),
        dyeingRate: role === "Floor" ? 0 : round2_(num_(row[5])),
        rmRate: role === "Floor" ? 0 : round2_(rmLotMap.get(rmLotId)?.rate ?? 0),
        fgLotNo: String(row[6] ?? "").trim(),
      });
    }
  }
  for (let index = 1; index < inventoryRows.length; index += 1) {
    const mill = String(inventoryRows[index][9] ?? inventoryRows[index][6] ?? "").trim();
    if (mill && !/^\d+$/.test(mill) && !mill.startsWith("C")) mills.add(mill);
  }

  return {
    status: "SUCCESS",
    email,
    role,
    openWeaverPOs,
    openMillJobs,
    mills: [...mills].sort(),
    greigeQualities: reference.greigeQualities,
    qualities: reference.qualities,
    nextPoNum: `PO-${maxPoSequence + 1}`,
  };
}

export async function buildAuthBootstrap_(): Promise<GreigeBootstrap> {
  const context = await getCurrentAccessContext();
  return getCachedGreigeBootstrap_(context.email, context.role);
}
