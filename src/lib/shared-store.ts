// Paylaşılan mağaza: yönetici, sahibi izin vermiş bir müşterinin eBay ve Etsy panelini kendi girişiyle GÖRÜR.
// Mağaza ikinci hesaba bağlanmaz; aynı mağaza iki hesapta olursa yükleme ve sipariş iki kez çalışır.
import type { NextRequest } from "next/server";

/** shortcut: izin veren hesaplar elle yazılı (User.id), sayı artarsa veritabanına taşınır. */
export const SHARED_OWNER_IDS: readonly string[] = ["cmxrwc7sp01actxddtpnf7lf9"];
export const SHARED_STORE_COOKIE = "lean-paylasilan-magaza";
export const SHARED_READONLY_MESSAGE = "Paylaşılan mağazayı yalnız görüntülüyorsun. Değişiklik için kendi paneline dön.";

/** Diğer platform panelleri hep girişi yapan kişinin kendi hesabıyla çalışır. */
const OTHER_PANELS = /^\/api\/(amazon|shopify)\//;
/** GET olduğu hâlde bağlantı kuran, anahtar gösteren ya da kod üreten adresler. */
const BLOCKED_READS = /\/connect$|^\/api\/(extension\/token|affiliate|referral)$/;

export function isAdminEmail(email: string | null | undefined): boolean {
  const admins = (process.env.ADMIN_EMAIL ?? "").split(",").map((e) => e.trim()).filter(Boolean);
  return Boolean(email && admins.includes(email));
}

/** Şu an bakılan mağaza sahibinin kimliği; yönetici değilse ya da izinli değilse null. */
export function viewedOwnerId(req: NextRequest, email: string | null | undefined): string | null {
  const id = req?.cookies?.get(SHARED_STORE_COOKIE)?.value;
  return id && SHARED_OWNER_IDS.includes(id) && isAdminEmail(email) ? id : null;
}

/** null: bu istek kendi hesabıyla sürer. Yazma ve hassas okuma "blocked" döner. */
export function resolveSharedRequest(req: NextRequest, email: string | null | undefined): { ownerId: string } | "blocked" | null {
  const ownerId = viewedOwnerId(req, email);
  if (!ownerId) return null;
  const { pathname } = new URL(req.url);
  if (OTHER_PANELS.test(pathname)) return null;
  return req.method === "GET" && !BLOCKED_READS.test(pathname) ? { ownerId } : "blocked";
}
