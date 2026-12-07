import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";

export const GREIGE_CACHE_TAG = "greige-bootstrap";
export const ACCESS_CONTROL_CACHE_TAG = "access-control";
export const REFERENCE_MAPS_CACHE_TAG = "reference-maps";

export function invalidateGreigeCaches_(path = "/greige"): void {
  revalidateTag(GREIGE_CACHE_TAG, "max");
  revalidateTag(ACCESS_CONTROL_CACHE_TAG, "max");
  revalidatePath(path);
}
