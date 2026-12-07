import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { batchGetRanges_ } from "@/lib/sheets";
import { GREIGE_CACHE_TAG, REFERENCE_MAPS_CACHE_TAG } from "@/lib/cache";
import type { ReferenceMaps, GreigeQualityMap } from "@/lib/greige-types";

async function getCachedReferenceMaps_(): Promise<ReferenceMaps> {
  "use cache";
  cacheLife("minutes");
  cacheTag(GREIGE_CACHE_TAG);
  cacheTag(REFERENCE_MAPS_CACHE_TAG);
  const [rows] = await batchGetRanges_(["Reference!A1:K"]);
  const greigeToFg: Record<string, string> = {};
  const greigeToFgUpper: Record<string, string> = {};
  const partyPackMap: Record<string, string> = {};
  const merchantMap: Record<string, { merchant: string }> = {};
  const greigeQualities: GreigeQualityMap[] = [];
  const parties = new Set<string>();
  const qualities = new Set<string>();

  for (let index = 2; index < rows.length; index += 1) {
    const row = rows[index];
    const article = String(row[1] ?? "").trim();
    const merchant = String(row[0] ?? "").trim();
    const party = String(row[3] ?? "").trim();
    const packType = String(row[4] ?? "").trim();
    const greige = String(row[9] ?? "").trim();
    const finished = String(row[10] ?? "").trim();
    if (article) {
      qualities.add(article);
      merchantMap[article.toUpperCase()] = { merchant: merchant || article };
    }
    if (party) parties.add(party);
    if (party && packType) partyPackMap[party.toUpperCase()] = packType;
    if (finished) qualities.add(finished);
    if (greige && !greigeToFg[greige]) {
      const mapped = finished || article || greige;
      greigeToFg[greige] = mapped;
      greigeToFgUpper[greige.toUpperCase()] = mapped;
      greigeQualities.push({ greige, finished: mapped });
    }
  }
  return {
    greigeToFg,
    greigeToFgUpper,
    partyPackMap,
    merchantMap,
    greigeQualities,
    parties: [...parties].sort(),
    qualities: [...qualities].sort(),
  };
}

export async function readReferenceMaps_(): Promise<ReferenceMaps> {
  return getCachedReferenceMaps_();
}

export function resolveFinishedQuality_(reference: ReferenceMaps, rawQuality: unknown): string {
  const quality = String(rawQuality ?? "").trim();
  if (!quality) return "";
  if (reference.greigeToFg[quality]) return reference.greigeToFg[quality];
  if (reference.greigeToFgUpper[quality.toUpperCase()]) return reference.greigeToFgUpper[quality.toUpperCase()];
  if (/\bgreige\b/i.test(quality)) {
    const stripped = quality.replace(/\s*greige\s*$/i, "").trim();
    if (/^\d+\s*lea$/i.test(stripped)) return `Pure Linen ${stripped} "58"`;
    return `${stripped} "58"`;
  }
  return quality;
}
