import "server-only";
import { getGoogleSheetsConnection } from "@/lib/google-sheets";
import type { SheetRow } from "@/lib/helpers";

export async function batchGetRanges_(ranges: readonly string[]): Promise<SheetRow[][]> {
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  try {
    const response = await sheets.spreadsheets.values.batchGet({
      spreadsheetId,
      ranges: [...ranges],
      valueRenderOption: "UNFORMATTED_VALUE",
      dateTimeRenderOption: "FORMATTED_STRING",
    });
    return ranges.map((_, index) => {
      const values = response.data.valueRanges?.[index]?.values ?? [];
      return values.map((row) => row.map((value) => value));
    });
  } catch (error) {
    const results = await Promise.all(ranges.map(async (range) => {
      try {
        const response = await sheets.spreadsheets.values.get({
          spreadsheetId,
          range,
          valueRenderOption: "UNFORMATTED_VALUE",
          dateTimeRenderOption: "FORMATTED_STRING",
        });
        return {
          rows: (response.data.values ?? []).map((row) => row.map((value) => value)),
          error: null as unknown,
        };
      } catch (error) {
        return { rows: [] as SheetRow[], error };
      }
    }));
    console.error("Google Sheets batch read failed; individual range fallback used.", error);
    const failedRanges = results
      .map((result, index) => result.error ? ranges[index] : null)
      .filter((range): range is string => range !== null);
    if (failedRanges.length) {
      console.error("Could not read one or more Google Sheets ranges.", failedRanges);
      throw new Error(`Could not read Google Sheets range(s): ${failedRanges.join(", ")}.`);
    }
    return results.map((result) => result.rows);
  }
}
