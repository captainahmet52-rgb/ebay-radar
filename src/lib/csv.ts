// CSV yazma/okuma — saf. Türkçe Excel için ayraç ";" ve UTF-8 BOM.

type Cell = string | number | Date | null | undefined;

function cell(v: Cell): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v).replace(".", ",") : ""; // Türkçe Excel: ondalık virgül
  // Excel uzun numarayı 3,98E+11 yapıp kaydedince bozar → ="123..." (parseCsv geri açar)
  if (typeof v === "string" && /^\d{11,}$/.test(v)) return `"=""${v}"""`;
  let s = v instanceof Date ? v.toISOString() : v;
  // Excel'de formül olarak çalışmasın (başlık/alıcı metni dışarıdan gelir)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function line(row: Cell[]): string {
  return row.map(cell).join(";") + "\r\n";
}

export function toCsv(headers: string[], rows: Cell[][]): string {
  return "\uFEFF" + [headers, ...rows].map(line).join("");
}

/** YYYY-AA-GG, Türkiye saatiyle (UTC gece yarısından sonra bir gün geri kalır). */
export function csvDay(d: Date): string {
  return d.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
}

export const EXPORT_PAGE = 1000;

/** İmleçle parça parça okuyup akıtır: 100 bin satır da belleğe toplanmaz. */
export function csvDownload(
  name: string,
  headers: string[],
  page: (cursor: string | undefined) => Promise<{ id: string; cells: Cell[] }[]>
): Response {
  const enc = new TextEncoder();
  let cursor: string | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(enc.encode(toCsv(headers, [])));
    },
    async pull(c) {
      const rows = await page(cursor);
      if (rows.length) c.enqueue(enc.encode(rows.map((r) => line(r.cells)).join("")));
      if (rows.length < EXPORT_PAGE) c.close();
      else cursor = rows[rows.length - 1].id;
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}-${csvDay(new Date())}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

/** ; , ya da sekme ayraçlı CSV okur (ayraç ilk satırdan anlaşılır); tırnaklı hücreleri destekler. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const first = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = [";", "\t", ","].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a));
  const rows: string[][] = [];
  let row: string[] = [];
  let buf = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { buf += '"'; i++; }
      else if (c === '"') quoted = false;
      else buf += c;
    } else if (c === '"' && buf === "") quoted = true;
    else if (c === sep) { row.push(buf.trim()); buf = ""; }
    else if (c === "\n") { row.push(buf.trim()); rows.push(row); row = []; buf = ""; }
    else buf += c;
  }
  row.push(buf.trim());
  rows.push(row);
  return rows.filter((r) => r.some((x) => x !== "")).map((r) => r.map((x) => x.replace(/^="(\d+)"$/, "$1")));
}
