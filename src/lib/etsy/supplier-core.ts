// Etsy tedarikçi akışı — saf kurallar (DB/ağ yok, test edilir).

// label_pending: kargo ödendi, etiket bekleniyor · label_ready: etiket + takip no hazır,
// tedarikçi ödemesi bekleniyor · sent → in_production → shipped: tedarikçide · cancelled
export const SUPPLIER_STATUSES = ["label_pending", "label_ready", "sent", "in_production", "shipped", "cancelled"] as const;
export type SupplierStatus = (typeof SUPPLIER_STATUSES)[number];
/** Tedarikçinin üzerindeki açık iş (iş yükü dengesi için). */
export const OPEN_STATUSES: SupplierStatus[] = ["sent", "in_production"];

export const LABEL_MAX_BYTES = 3 * 1024 * 1024;
export const DESIGN_MAX_BYTES = 4 * 1024 * 1024;
export const DESIGN_MAX_FILES = 4;
export const FILE_MIN_BYTES = 200;
export const NOTE_MAX = 1000;

export type FileMime = "application/pdf" | "image/jpeg" | "image/png" | "image/webp";

/** Dosyanın gerçek türü (imza baytları; uzantıya güvenilmez). */
export function sniffFileMime(buf: Uint8Array): FileMime | null {
  if (buf.length >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return "application/pdf";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (
    buf.length >= 12 &&
    String.fromCharCode(...buf.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...buf.slice(8, 12)) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export type FileCheck = { ok: true; mime: FileMime } | { ok: false; error: string };

/** Barkod: PDF ya da görsel, ≤3 MB. Tasarım görseli: yalnız görsel, ≤4 MB. */
export function checkUpload(kind: "label" | "design", bytes: Uint8Array): FileCheck {
  const max = kind === "label" ? LABEL_MAX_BYTES : DESIGN_MAX_BYTES;
  const what = kind === "label" ? "Kargo barkodu" : "Görsel";
  if (bytes.length < FILE_MIN_BYTES) return { ok: false, error: `${what} dosyası boş ya da bozuk` };
  if (bytes.length > max) return { ok: false, error: `${what} en fazla ${max / 1024 / 1024} MB olabilir` };
  const mime = sniffFileMime(bytes);
  if (!mime) return { ok: false, error: `${what} PDF, JPG, PNG ya da WEBP olmalı` };
  if (kind === "design" && mime === "application/pdf") return { ok: false, error: "Görsel olarak PDF yüklenemez" };
  return { ok: true, mime };
}

/** İndirme adı: yalnız güvenli karakterler. */
export function safeFileName(name: string, mime: FileMime): string {
  const ext = mime === "application/pdf" ? "pdf" : mime === "image/jpeg" ? "jpg" : mime === "image/png" ? "png" : "webp";
  const base = name.replace(/\.[^.]*$/, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "dosya";
  return `${base}.${ext}`;
}

export function sameCategory(a: string | null | undefined, b: string | null | undefined): boolean {
  return Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());
}

export interface SupplierCandidate {
  id: string;
  supplierCategory: string | null;
  openOrders: number;
}

/** Kategoriye uyan tedarikçilerden işi en az olan (eşitlikte id sırası — kararlı). */
export function pickSupplier(candidates: SupplierCandidate[], category: string): SupplierCandidate | null {
  const fit = candidates.filter((c) => sameCategory(c.supplierCategory, category));
  if (!fit.length) return null;
  return [...fit].sort((x, y) => x.openOrders - y.openOrders || x.id.localeCompare(y.id))[0];
}

/** Tedarikçinin yapabileceği geçişler: sent → in_production → shipped. */
export function canSupplierMove(from: string, to: SupplierStatus): boolean {
  if (to === "in_production") return from === "sent";
  if (to === "shipped") return from === "sent" || from === "in_production";
  return false;
}

// ── Ürün türleri (admin girer, satıcı siparişte seçer) ──

export const PRODUCT_TYPE_NAME_MAX = 60;
export const COST_TRY_MAX = 100_000;
export const WEIGHT_G_MAX = 30_000;
export const DIM_CM_MAX = 150;

export interface ProductTypeValues {
  costTry: number | null;
  weightG: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
}

/** Tedarikçiye gönderilebilir mi: fiyat girilmiş olmalı. */
export function canForward(t: Pick<ProductTypeValues, "costTry">): boolean {
  return typeof t.costTry === "number" && t.costTry > 0;
}

/** Kargo etiketi alınabilir mi: ağırlık + üç ölçü girilmiş olmalı. */
export function canShip(t: ProductTypeValues): boolean {
  return [t.weightG, t.lengthCm, t.widthCm, t.heightCm].every((v) => typeof v === "number" && v > 0);
}

/** TL → USD (cüzdan USD). Kur yoksa ya da fiyat yoksa null. */
export function costTryToUsd(costTry: number | null, usdTryRate: number): number | null {
  if (!(typeof costTry === "number" && costTry > 0) || !(usdTryRate > 0)) return null;
  return Math.round((costTry / usdTryRate) * 100) / 100;
}

/** Ürün türünden kargo paketi (kg/cm). Ağırlık/ölçü eksikse null. */
export function parcelOf(t: ProductTypeValues): { weightKg: number; lengthCm: number; widthCm: number; heightCm: number } | null {
  if (!canShip(t)) return null;
  return {
    weightKg: Math.round(((t.weightG as number) / 1000) * 1000) / 1000,
    lengthCm: t.lengthCm as number,
    widthCm: t.widthCm as number,
    heightCm: t.heightCm as number,
  };
}

/** Kuruşa yuvarla (cüzdan USD). */
export const roundUsd = (n: number): number => Math.round(n * 100) / 100;
