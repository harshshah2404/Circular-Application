"use server";

import { revalidatePath, revalidateTag, updateTag } from "next/cache";
import { requireRole } from "@/lib/access-control";
import { FINISHED_GOODS_CACHE_TAG } from "@/lib/finished-goods-cache";
import { INVENTORY_CACHE_TAG, INVENTORY_PIVOT_CACHE_TAG } from "@/lib/inventory-pivot-data";
import { SCANNER_CACHE_TAG } from "@/lib/scanner-data";
import {
  purgeNilInventory,
  submitDirectFinishedGoods,
  submitFinishedGoods,
} from "@/lib/finished-goods-operations";
import { loadFinishedGoodsBootstrap, searchStickerData } from "@/lib/finished-goods-data";
import type {
  FinishedGoodsActionResponse,
  FinishedGoodsBootstrap,
  SearchStickersPayload,
  StickerSearchResponse,
  SubmitDirectFGPayload,
  SubmitFGPayload,
} from "@/lib/finished-goods-types";

const FINISHED_GOODS_ROLES = ["Admin", "Management", "Floor"] as const;

function invalidateFinishedGoodsCaches(): void {
  for (const tag of [
    FINISHED_GOODS_CACHE_TAG,
    SCANNER_CACHE_TAG,
    INVENTORY_CACHE_TAG,
    INVENTORY_PIVOT_CACHE_TAG,
  ]) {
    updateTag(tag);
    revalidateTag(tag, "max");
  }
  for (const path of ["/fginward", "/reprint", "/scanner", "/"]) revalidatePath(path);
}

function errorMessage(error: unknown, fallback: string): string {
  console.error(fallback, error);
  return error instanceof Error ? error.message : fallback;
}

async function attachRefreshedLists(
  result: FinishedGoodsActionResponse,
): Promise<FinishedGoodsActionResponse> {
  if (result.status !== "SUCCESS") return result;
  try {
    const bootstrap = await loadFinishedGoodsBootstrap();
    if (bootstrap.status === "SUCCESS") {
      return {
        ...result,
        openMillJobs: bootstrap.openMillJobs,
        recentLots: bootstrap.recentLots,
      };
    }
    return {
      ...result,
      message: `${result.message} The inward was saved, but refreshed lot data could not be loaded: ${bootstrap.message ?? "use Refresh data to retry."}`,
    };
  } catch (error) {
    return {
      ...result,
      message: `${result.message} The inward was saved, but refreshed lot data could not be loaded: ${errorMessage(error, "use Refresh data to retry.")}`,
    };
  }
}

export async function refreshFinishedGoodsAction(): Promise<FinishedGoodsBootstrap> {
  await requireRole([...FINISHED_GOODS_ROLES]);
  try {
    updateTag(FINISHED_GOODS_CACHE_TAG);
    revalidateTag(FINISHED_GOODS_CACHE_TAG, "max");
    return await loadFinishedGoodsBootstrap();
  } catch (error) {
    return {
      status: "ERROR",
      message: errorMessage(error, "Finished Goods data could not be refreshed. Check the Sheets connection and try again."),
      email: "",
      role: "Unauthorized",
      openMillJobs: [],
      recentLots: [],
      mills: [],
      qualities: [],
    };
  }
}

export async function submitFinishedGoodsAction(
  payload: SubmitFGPayload,
): Promise<FinishedGoodsActionResponse> {
  const context = await requireRole([...FINISHED_GOODS_ROLES]);
  try {
    let result = await submitFinishedGoods(payload);
    if (result.status === "SUCCESS") {
      invalidateFinishedGoodsCaches();
      result = await attachRefreshedLists(result);
    }
    return maskFinishedGoodsRates(result, context.shouldMaskRates);
  } catch (error) {
    invalidateFinishedGoodsCaches();
    return {
      status: "ERROR",
      message: errorMessage(error, "Finished Goods could not be received. Check the Sheets connection and refresh before retrying."),
    };
  }
}

export async function submitDirectFinishedGoodsAction(
  payload: SubmitDirectFGPayload,
): Promise<FinishedGoodsActionResponse> {
  const context = await requireRole([...FINISHED_GOODS_ROLES]);
  try {
    let result = await submitDirectFinishedGoods(payload);
    if (result.status === "SUCCESS") {
      invalidateFinishedGoodsCaches();
      result = await attachRefreshedLists(result);
    }
    return maskFinishedGoodsRates(result, context.shouldMaskRates);
  } catch (error) {
    invalidateFinishedGoodsCaches();
    return {
      status: "ERROR",
      message: errorMessage(error, "Direct Finished Goods inward failed. Refresh inventory before retrying."),
    };
  }
}

function maskFinishedGoodsRates(
  result: FinishedGoodsActionResponse,
  shouldMaskRates: boolean,
): FinishedGoodsActionResponse {
  if (!shouldMaskRates || result.status !== "SUCCESS") return result;
  return {
    ...result,
    message: result.message.replace(/ \| (?:Provisional )?Landed Cost: ₹-?[\d.]+\/m\./g, " | Cost details hidden for Floor role."),
    landedCost: undefined,
  };
}

export async function purgeNilAction(): Promise<{ status: "SUCCESS" | "ERROR"; message: string }> {
  await requireRole([...FINISHED_GOODS_ROLES]);
  try {
    const result = await purgeNilInventory();
    if (result.status === "SUCCESS") invalidateFinishedGoodsCaches();
    return result;
  } catch (error) {
    return {
      status: "ERROR",
      message: errorMessage(error, "Depleted inventory rows could not be purged. Refresh and retry."),
    };
  }
}

export async function searchStickersAction(
  payload: SearchStickersPayload,
): Promise<StickerSearchResponse> {
  await requireRole([...FINISHED_GOODS_ROLES]);
  try {
    return await searchStickerData(payload);
  } catch (error) {
    return {
      status: "ERROR",
      message: errorMessage(error, "Sticker search failed. Check the Sheets connection and try again."),
    };
  }
}
