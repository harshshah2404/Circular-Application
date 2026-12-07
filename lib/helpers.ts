export type SheetRow = readonly unknown[];

export function num_(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value === null || value === undefined) return 0;
  const parsed = Number.parseFloat(String(value).replace(/[₹,\s]/g, "").trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

export function round2_(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function fmtDate_(value: unknown, pattern = "dd-MMM-yyyy", timeZone?: string): string {
  const date = parseAnyDate_(value) ?? new Date();
  const zonedParts = timeZone
    ? new Map(new Intl.DateTimeFormat("en-GB", {
      timeZone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date).map((part) => [part.type, part.value]))
    : null;
  const year = zonedParts ? Number(zonedParts.get("year")) : date.getFullYear();
  const monthNumber = zonedParts ? Number(zonedParts.get("month")) : date.getMonth() + 1;
  const dayNumber = zonedParts ? Number(zonedParts.get("day")) : date.getDate();
  const hours = zonedParts ? Number(zonedParts.get("hour")) : date.getHours();
  const minutes = zonedParts ? Number(zonedParts.get("minute")) : date.getMinutes();
  const seconds = zonedParts ? Number(zonedParts.get("second")) : date.getSeconds();
  if (pattern === "yyyy-MM-dd") {
    return [
      year,
      String(monthNumber).padStart(2, "0"),
      String(dayNumber).padStart(2, "0"),
    ].join("-");
  }
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = String(dayNumber).padStart(2, "0");
  if (pattern === "dd-MM-yy HH:mm") {
    return `${day}-${String(monthNumber).padStart(2, "0")}-${String(year).slice(-2)} ${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  }
  if (pattern === "dd/MM/yyyy HH:mm:ss") {
    return `${day}/${String(monthNumber).padStart(2, "0")}/${year} ${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  if (pattern === "dd-MMM-yy") {
    return `${day}-${months[monthNumber - 1]}-${String(year).slice(-2)}`;
  }
  if (pattern === "dd-MMM-yyyy HH:mm:ss" || pattern === "dd-MMM-yyyy HH:mm") {
    const time = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
    return `${day}-${months[monthNumber - 1]}-${year} ${time}${pattern.endsWith(":ss") ? `:${String(seconds).padStart(2, "0")}` : ""}`;
  }
  return `${day}-${months[monthNumber - 1]}-${year}`;
}

export function parseAnyDate_(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const text = String(value).trim();
  if (!text) return null;

  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 12);

  const dmyNumber = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (dmyNumber) {
    let year = Number(dmyNumber[3]);
    if (year < 100) year += 2000;
    return new Date(year, Number(dmyNumber[2]) - 1, Number(dmyNumber[1]), 12);
  }

  const dmyMonth = text.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{2,4})/);
  if (dmyMonth) {
    const monthNames = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    const month = monthNames.indexOf(dmyMonth[2].toLowerCase());
    if (month >= 0) {
      let year = Number(dmyMonth[3]);
      if (year < 100) year += 2000;
      return new Date(year, month, Number(dmyMonth[1]), 12);
    }
  }

  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function normalizeLotNo_(rawLot: unknown): string {
  const value = String(rawLot ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (!value) return "";
  if (value.startsWith("L")) {
    const rest = value.slice(1);
    if (/^\d+$/.test(rest) && rest.length < 5) return `L${rest.padStart(5, "0")}`;
    return value;
  }
  if (/^\d+$/.test(value)) return `L${value.padStart(5, "0")}`;
  return `L${value}`;
}

export function normalizeTakaNo_(rawTaka: unknown): string {
  const value = String(rawTaka ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (!value) return "T01";
  const digits = value.replace(/^T/i, "");
  if (/^\d+$/.test(digits)) {
    const number = Number.parseInt(digits, 10);
    return `T${number < 10 ? "0" : ""}${number}`;
  }
  return value.startsWith("T") ? value : `T${value}`;
}

export function normalizeColourCode_(rawColour: unknown): string {
  const value = String(rawColour ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (!value) return "";
  return value.startsWith("C") ? value : `C${value}`;
}
