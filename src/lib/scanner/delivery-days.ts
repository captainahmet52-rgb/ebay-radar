const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
  september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};

function dateFor(month: number, day: number, year: number, scan: Date): Date | null {
  let date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  if (date.getTime() < Date.UTC(scan.getUTCFullYear(), scan.getUTCMonth(), scan.getUTCDate())) {
    date = new Date(Date.UTC(year + 1, month - 1, day));
  }
  return date;
}

export function parseDeliveryDays(text: unknown, scannedAt: Date): number | null {
  if (typeof text !== "string" || !text.trim() || Number.isNaN(scannedAt.getTime())) return null;
  const value = text.toLowerCase();
  let target: Date | null = null;
  const dates: Date[] = [];
  const re = /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\s+(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\b|\b(\d{1,2})\s*[-–]\s*(\d{1,2})\s+(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\b|\b(\d{1,2})\s+(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\b/gi;
  for (const m of value.matchAll(re)) {
    const month = MONTHS[(m[1] ?? m[6] ?? m[8]).toLowerCase()];
    const firstDay = Number(m[2] ?? m[4] ?? m[7]);
    const lastDay = m[3] ?? m[5];
    const first = dateFor(month, firstDay, scannedAt.getUTCFullYear(), scannedAt);
    if (first) dates.push(first);
    if (lastDay) {
      const endMonth = m[6] ? MONTHS[m[6].toLowerCase()] : month;
      const end = dateFor(endMonth, Number(lastDay), scannedAt.getUTCFullYear(), scannedAt);
      if (end) dates.push(end);
    }
  }
  if (dates.length) target = dates.reduce((a, b) => a > b ? a : b);
  else if (/\btomorrow\b/.test(value)) target = new Date(Date.UTC(scannedAt.getUTCFullYear(), scannedAt.getUTCMonth(), scannedAt.getUTCDate() + 1));
  else if (/\btoday\b/.test(value)) target = new Date(Date.UTC(scannedAt.getUTCFullYear(), scannedAt.getUTCMonth(), scannedAt.getUTCDate()));
  else if (/\bovernight\b/.test(value)) target = new Date(Date.UTC(scannedAt.getUTCFullYear(), scannedAt.getUTCMonth(), scannedAt.getUTCDate() + 1));
  if (!target) return null;
  const start = Date.UTC(scannedAt.getUTCFullYear(), scannedAt.getUTCMonth(), scannedAt.getUTCDate());
  const days = Math.round((target.getTime() - start) / 86400000);
  return days >= 0 && days <= 90 ? days : null;
}

export function deliveryDaysFromResult(result: unknown, asin: string, fallbackAt: Date): number | null | undefined {
  if (!result || typeof result !== "object") return undefined;
  const r = result as Record<string, unknown>;
  if (r.page_ok === false || r.notFound === true || r.buybox_present !== true || r.redirected === true ||
    (typeof r.final_asin === "string" && r.final_asin.toUpperCase() !== asin.toUpperCase())) return undefined;
  const scannedAt = typeof r.scanned_at === "string" && !Number.isNaN(Date.parse(r.scanned_at)) ? new Date(r.scanned_at) : fallbackAt;
  return parseDeliveryDays(r.delivery_text, scannedAt);
}
