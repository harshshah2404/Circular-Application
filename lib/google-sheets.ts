import "server-only";
import { google } from "googleapis";

function requiredEnvironmentVariable(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required server environment variable: ${name}`);
  }
  return value;
}

export function getGoogleSheetsConnection() {
  const auth = new google.auth.JWT({
    email: requiredEnvironmentVariable("GOOGLE_CLIENT_EMAIL"),
    key: requiredEnvironmentVariable("GOOGLE_PRIVATE_KEY").replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });

  return {
    sheets: google.sheets({ version: "v4", auth }),
    spreadsheetId: requiredEnvironmentVariable("GOOGLE_SHEET_ID"),
  };
}
