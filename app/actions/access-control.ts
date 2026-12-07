"use server";

import {
  refreshAccessControl,
  removeAccess,
  upsertAccess,
  type AccessMutationResponse,
  type RemoveAccessPayload,
  type UpsertAccessPayload,
} from "@/lib/access-control";

export async function upsertAccessAction(payload: UpsertAccessPayload): Promise<AccessMutationResponse> {
  return upsertAccess(payload);
}

export async function removeAccessAction(payload: RemoveAccessPayload): Promise<AccessMutationResponse> {
  return removeAccess(payload);
}

export async function refreshAccessControlAction(): Promise<AccessMutationResponse> {
  return refreshAccessControl();
}
