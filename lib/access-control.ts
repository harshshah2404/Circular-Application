import "server-only";

import { cacheLife, cacheTag, revalidatePath, revalidateTag, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { ACCESS_CONTROL_CACHE_TAG } from "@/lib/cache";
import { getGoogleSheetsConnection } from "@/lib/google-sheets";

export type UserRole = "Admin" | "Management" | "Floor" | "Unauthorized";

export function shouldMaskRates(role: UserRole): boolean {
  return role === "Floor";
}

export interface AccessEntry {
  email: string;
  role: UserRole;
  sheetRow: number;
}

export interface AccessContext {
  email: string;
  role: UserRole;
  isAuthenticated: boolean;
  canAdminActions: boolean;
  canManageAccess: boolean;
  shouldMaskRates: boolean;
  accessControlError?: AccessControlErrorCode;
}

export type AccessControlErrorCode = "SHEET_UNAVAILABLE" | "SHEETS_UNAVAILABLE";

export type AccessControlLoadResult =
  | { status: "SUCCESS"; entries: AccessEntry[] }
  | { status: "ERROR"; code: AccessControlErrorCode; message: string };

export interface AccessMutationResponse {
  status: "SUCCESS" | "ERROR";
  message: string;
  accessList?: AccessEntry[];
}

export interface UpsertAccessPayload {
  email: string;
  role: Exclude<UserRole, "Unauthorized">;
  password?: string;
}

export interface RemoveAccessPayload {
  email: string;
}

const roleRank: Record<UserRole, number> = {
  Unauthorized: 0,
  Floor: 1,
  Management: 2,
  Admin: 3,
};

function normalizeRole(value: unknown): UserRole {
  const role = String(value ?? "").trim();
  if (/^admin$/i.test(role)) return "Admin";
  if (/^management$/i.test(role)) return "Management";
  if (/^floor$/i.test(role)) return "Floor";
  return "Unauthorized";
}

function accessControlError(error: unknown): AccessControlLoadResult {
  let status: number | undefined;
  if (typeof error === "object" && error !== null) {
    if ("code" in error && typeof error.code === "number") {
      status = error.code;
    } else if (
      "response" in error
      && typeof error.response === "object"
      && error.response !== null
      && "status" in error.response
      && typeof error.response.status === "number"
    ) {
      status = error.response.status;
    }
  }
  if (status === 400 || status === 404) {
    return {
      status: "ERROR",
      code: "SHEET_UNAVAILABLE",
      message: "The Access_Control sheet is unavailable. Add the sheet and a header row to enable role access.",
    };
  }
  console.error("Could not load Access_Control from Google Sheets.", error);
  return {
    status: "ERROR",
    code: "SHEETS_UNAVAILABLE",
    message: "Access roles could not be loaded. Check the Google Sheets connection and try again.",
  };
}

async function loadCachedAccessControl(): Promise<AccessControlLoadResult> {
  "use cache";
  cacheLife("minutes");
  cacheTag(ACCESS_CONTROL_CACHE_TAG);

  try {
    const { sheets, spreadsheetId } = getGoogleSheetsConnection();
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "Access_Control!A1:B",
      valueRenderOption: "UNFORMATTED_VALUE",
    });
    const rows = response.data.values ?? [];
    const entries: AccessEntry[] = [];

    for (let index = 1; index < rows.length; index += 1) {
      const email = String(rows[index][0] ?? "").trim().toLowerCase();
      if (!email) continue;
      entries.push({
        email,
        role: normalizeRole(rows[index][1]),
        sheetRow: index + 1,
      });
    }

    return { status: "SUCCESS", entries };
  } catch (error) {
    return accessControlError(error);
  }
}

export async function loadAccessControl(): Promise<AccessControlLoadResult> {
  return loadCachedAccessControl();
}

export async function getRoleForEmail(email: string): Promise<UserRole> {
  const normalizedEmail = String(email ?? "").trim().toLowerCase();
  if (!normalizedEmail) return "Unauthorized";
  const access = await loadAccessControl();
  if (access.status === "ERROR") return "Unauthorized";

  let resolvedRole: UserRole = "Unauthorized";
  for (const entry of access.entries) {
    if (entry.email === normalizedEmail && roleRank[entry.role] > roleRank[resolvedRole]) {
      resolvedRole = entry.role;
    }
  }
  return resolvedRole;
}

export async function getCurrentAccessContext(): Promise<AccessContext> {
  const session = await auth();
  const email = String(session?.user?.email ?? "").trim().toLowerCase();
  if (!email) {
    return {
      email: "",
      role: "Unauthorized",
      isAuthenticated: false,
      canAdminActions: false,
      canManageAccess: false,
      shouldMaskRates: false,
    };
  }

  const access = await loadAccessControl();
  const role = access.status === "SUCCESS"
    ? getRoleFromEntries(email, access.entries)
    : "Unauthorized";
  return {
    email,
    role,
    isAuthenticated: true,
    canAdminActions: role === "Admin" || role === "Management",
    canManageAccess: role === "Admin",
    shouldMaskRates: shouldMaskRates(role),
    ...(access.status === "ERROR" ? { accessControlError: access.code } : {}),
  };
}

function getRoleFromEntries(email: string, entries: AccessEntry[]): UserRole {
  let resolvedRole: UserRole = "Unauthorized";
  for (const entry of entries) {
    if (entry.email === email && roleRank[entry.role] > roleRank[resolvedRole]) {
      resolvedRole = entry.role;
    }
  }
  return resolvedRole;
}

export async function requireAuth(): Promise<AccessContext> {
  const context = await getCurrentAccessContext();
  if (!context.isAuthenticated) redirect("/login");
  return context;
}

export async function requireRole(allowedRoles: UserRole[]): Promise<AccessContext> {
  const context = await requireAuth();
  if (!allowedRoles.includes(context.role)) redirect("/unauthorized");
  return context;
}

function normalizeTargetEmail(value: unknown): string | null {
  const email = String(value ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

async function readAccessSheetForMutation() {
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "Access_Control!A1:C",
    valueRenderOption: "UNFORMATTED_VALUE",
  });
  return {
    sheets,
    spreadsheetId,
    rows: response.data.values ?? [],
  };
}

async function refreshedAccessList(): Promise<AccessEntry[]> {
  updateTag(ACCESS_CONTROL_CACHE_TAG);
  revalidateTag(ACCESS_CONTROL_CACHE_TAG, "max");
  revalidatePath("/access-control");
  revalidatePath("/master-data");
  const result = await loadAccessControl();
  if (result.status === "ERROR") throw new Error(result.message);
  return result.entries;
}

export async function upsertAccess(payload: UpsertAccessPayload): Promise<AccessMutationResponse> {
  await requireRole(["Admin"]);
  const email = normalizeTargetEmail(payload?.email);
  if (!email) return { status: "ERROR", message: "Enter a valid email address." };
  const role = normalizeRole(payload?.role);
  if (role === "Unauthorized") {
    return { status: "ERROR", message: "Role must be Admin, Management, or Floor." };
  }

  try {
    const { sheets, spreadsheetId, rows } = await readAccessSheetForMutation();
    const password = typeof payload?.password === "string" ? payload.password : "";
    const matchingRows: number[] = [];
    for (let index = 1; index < rows.length; index += 1) {
      if (String(rows[index][0] ?? "").trim().toLowerCase() === email) {
        matchingRows.push(index + 1);
      }
    }

    if (matchingRows.length === 0 && !password) {
      return { status: "ERROR", message: "Enter a password when adding a new Access_Control user." };
    }

    if (rows.length === 0) {
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: "Access_Control!A1:C2",
        valueInputOption: "RAW",
        requestBody: {
          values: [["Email", "Role", "Password"], [email, role, password]],
        },
      });
    } else {
      const passwordHeader = String(rows[0][2] ?? "").trim();
      if (passwordHeader && passwordHeader.toLowerCase() !== "password") {
        return {
          status: "ERROR",
          message: "Access_Control column C must be labeled Password before saving credentials.",
        };
      }
      if (!passwordHeader) {
        await sheets.spreadsheets.values.update({
          spreadsheetId,
          range: "Access_Control!C1",
          valueInputOption: "RAW",
          requestBody: { values: [["Password"]] },
        });
      }

      if (matchingRows.length > 0) {
        await sheets.spreadsheets.values.batchUpdate({
          spreadsheetId,
          requestBody: {
            valueInputOption: "RAW",
            data: matchingRows.flatMap((row) => [
              { range: `Access_Control!B${row}`, values: [[role]] },
              ...(password ? [{ range: `Access_Control!C${row}`, values: [[password]] }] : []),
            ]),
          },
        });
      } else {
        await sheets.spreadsheets.values.append({
          spreadsheetId,
          range: "Access_Control!A:C",
          valueInputOption: "RAW",
          insertDataOption: "INSERT_ROWS",
          requestBody: { values: [[email, role, password]] },
        });
      }
    }
    const accessList = await refreshedAccessList();
    return {
      status: "SUCCESS",
      message: `${matchingRows.length ? "Updated" : "Added"} ${email} as ${role} in Access_Control.`,
      accessList,
    };
  } catch (error) {
    console.error("Could not update Access_Control.", error);
    return {
      status: "ERROR",
      message: "The access role could not be saved. Check that the Access_Control sheet is available and try again.",
    };
  }
}

export async function removeAccess(payload: RemoveAccessPayload): Promise<AccessMutationResponse> {
  await requireRole(["Admin"]);
  const email = normalizeTargetEmail(payload?.email);
  if (!email) return { status: "ERROR", message: "Enter a valid email address." };

  try {
    const { sheets, spreadsheetId, rows } = await readAccessSheetForMutation();
    const adminEmails = new Set<string>();
    const matchingRows: number[] = [];
    for (let index = 1; index < rows.length; index += 1) {
      const rowEmail = String(rows[index][0] ?? "").trim().toLowerCase();
      const rowRole = normalizeRole(rows[index][1]);
      if (rowEmail && rowRole === "Admin") adminEmails.add(rowEmail);
      if (rowEmail === email) matchingRows.push(index + 1);
    }

    if (adminEmails.has(email) && adminEmails.size <= 1) {
      return {
        status: "ERROR",
        message: "Safety Lock: Cannot remove the last Admin user from Access_Control.",
      };
    }

    if (matchingRows.length > 0) {
      const metadata = await sheets.spreadsheets.get({
        spreadsheetId,
        fields: "sheets(properties(sheetId,title))",
      });
      const accessSheet = metadata.data.sheets?.find(
        (sheet) => sheet.properties?.title === "Access_Control",
      );
      const sheetId = accessSheet?.properties?.sheetId;
      if (sheetId === undefined) {
        return {
          status: "ERROR",
          message: "The Access_Control sheet is unavailable. No users were removed.",
        };
      }
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
          requests: matchingRows.reverse().map((row) => ({
            deleteDimension: {
              range: {
                sheetId,
                dimension: "ROWS",
                startIndex: row - 1,
                endIndex: row,
              },
            },
          })),
        },
      });
    }

    const accessList = await refreshedAccessList();
    return {
      status: "SUCCESS",
      message: matchingRows.length
        ? `Removed '${email}' from Access_Control.`
        : `Email '${email}' was not present in Access_Control.`,
      accessList,
    };
  } catch (error) {
    console.error("Could not remove user from Access_Control.", error);
    return {
      status: "ERROR",
      message: "The access role could not be removed. Check that the Access_Control sheet is available and try again.",
    };
  }
}

export async function refreshAccessControl(): Promise<AccessMutationResponse> {
  await requireRole(["Admin"]);
  try {
    const accessList = await refreshedAccessList();
    revalidatePath("/access-control");
    return { status: "SUCCESS", message: "Access roles refreshed.", accessList };
  } catch (error) {
    console.error("Could not refresh Access_Control.", error);
    return {
      status: "ERROR",
      message: "Access roles could not be refreshed. Check the Google Sheets connection and try again.",
    };
  }
}
