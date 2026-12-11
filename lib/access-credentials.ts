import "server-only";

import { getGoogleSheetsConnection } from "@/lib/google-sheets";

export async function verifyAccessCredentials(
  email: string,
  password: string,
): Promise<{ id: string; email: string; name: string } | null> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !password) return null;

  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "Access_Control!A2:C",
    valueRenderOption: "UNFORMATTED_VALUE",
  });
  const matchingRow = (response.data.values ?? []).find((row) =>
    String(row[0] ?? "").trim().toLowerCase() === normalizedEmail
    && String(row[2] ?? "") === password,
  );
  if (!matchingRow) return null;

  return {
    id: normalizedEmail,
    email: normalizedEmail,
    name: normalizedEmail,
  };
}
