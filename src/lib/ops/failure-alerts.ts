// Sahibe (ekip botundan) giden "bir şey bozuldu" bildirimleri:
//   - BullMQ worker işi kalıcı olarak başarısız oldu
//   - Next.js istek hatası (instrumentation.onRequestError)
// Hata bildirimi ASLA çağıranı bozmaz; token/e-posta/sorgu dizesi metne girmez.
import type { Worker } from "bullmq";
import { ALERT_DEDUPE_MS, alertHash, sanitizeAlertText } from "@/lib/ops/alert-text";
import { notifyOwner } from "@/lib/ops/notify";
import { formatPauseDate, nextMonthStartUtc } from "@/lib/ebay/limit-pause";
import { prisma } from "@/lib/prisma";
import { storeName } from "@/lib/store-name";

const EBAY_LIMIT_DEDUPE_MS = 24 * 60 * 60 * 1000;
const PRODUCT_TITLE_MAX = 40;

const QUEUE_TR: Record<string, string> = {
  "publish-listing": "İlan yayınlama",
  "update-listing": "İlan güncelleme",
  "poll-orders": "eBay sipariş çekme",
  "dispatch-poll-orders": "Sipariş tarama",
  "verify-order": "Sipariş doğrulama",
  "refresh-tokens": "eBay oturum yenileme",
  "amazon-poll-orders": "Amazon sipariş çekme",
  "shopify-poll-orders": "Shopify sipariş çekme",
  "poll-product": "Ürün fiyat/stok kontrolü",
  "ebay-auto-upload": "Otomatik ilan yükleme",
  "listing-import": "İlan içe aktarma",
  "ebay-messages": "eBay mesaj çekme",
  "ebay-cases": "eBay vaka çekme",
  "ebay-ads": "eBay reklam",
  "ebay-listing-recheck": "eBay ilan kontrolü",
  "listing-health": "İlan sağlık kontrolü",
};

export interface FailureContext {
  store?: string;
  product?: string;
}

export interface HumanFailure {
  text: string;
  dedupeKey: string;
  dedupeMs: number;
}

function rawMessage(err: unknown): string {
  return err instanceof Error ? err.message : typeof err === "string" ? err : String(err ?? "");
}

function ebayExplanation(code: string, raw: string): string {
  const eMsg = /"message"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(raw)?.[1] ?? "";
  if (code === "25002" && /exceed the amount you can list/i.test(eMsg)) {
    const usd = /USD\s*([\d.]+)/.exec(eMsg)?.[1];
    const left = usd ? ` (${usd.replace(/\.$/, "").replace(".", ",")} $ daha listelenebilir)` : "";
    return `Mağazanın bu ayki eBay satış tutarı limiti doldu${left}. Ay dönünce yükleme devam eder. Bu mağazaya yükleme ${formatPauseDate(nextMonthStartUtc())} tarihine kadar durduruldu.`;
  }
  if (code === "25019") {
    return "eBay bu ilanı engelledi (kod 25019). Genelde mağaza kısıtlaması: eBay Mesajlar'daki kısıtlama yazısına bakılmalı.";
  }
  return `eBay hatası (kod ${code}): ${sanitizeAlertText(eMsg, 120)}`;
}

/** Ham worker hatasını kısa Türkçe bildirime çevirir; null = bildirim gönderme. */
export function humanizeFailure(queue: string, jobName: string | undefined, err: unknown, ctx: FailureContext = {}): HumanFailure | null {
  void jobName;
  const raw = rawMessage(err);
  // SP-API en sonda bağlanacak: yapılandırılmamış olması hata değil
  if (/SP-API yapılandırılmadı/.test(raw)) return null;

  const code = /"errorId"\s*:\s*(\d+)/.exec(raw)?.[1];
  const explanation = code ? ebayExplanation(code, raw) : sanitizeAlertText(raw);
  const store = ctx.store ? sanitizeAlertText(ctx.store, 40) : "";
  const product = ctx.product ? sanitizeAlertText(ctx.product, PRODUCT_TITLE_MAX) : "";
  const job = QUEUE_TR[queue] ?? queue;
  const text = `${store ? `${store}: ` : ""}${product ? `${product} — ` : ""}${job} olmadı.\n${explanation}`;

  if (code === "25002" || code === "25019") {
    return { text, dedupeKey: `ebay.${code}.${store || queue}`, dedupeMs: EBAY_LIMIT_DEDUPE_MS };
  }
  return { text, dedupeKey: `worker.${queue}.${alertHash(sanitizeAlertText(raw))}`, dedupeMs: ALERT_DEDUPE_MS };
}

/** İş verisinden mağaza/ürün bağlamı; hata olursa bağlamsız döner (bildirimi bozmaz). */
export async function lookupFailureContext(data: unknown): Promise<FailureContext> {
  try {
    if (!data || typeof data !== "object") return {};
    const { listingId, ebayAccountId } = data as { listingId?: unknown; ebayAccountId?: unknown };
    if (typeof listingId === "string") {
      const l = await prisma.listing.findUnique({
        where: { id: listingId },
        select: { ebayAccount: { select: { ebayUserId: true, ebayUsername: true } }, product: { select: { title: true, asin: true } } },
      });
      return { store: l?.ebayAccount ? storeName(l.ebayAccount) : undefined, product: l?.product?.title || l?.product?.asin || undefined };
    }
    if (typeof ebayAccountId === "string") {
      const a = await prisma.ebayAccount.findUnique({ where: { id: ebayAccountId }, select: { ebayUserId: true, ebayUsername: true } });
      return { store: a ? storeName(a) : undefined };
    }
  } catch {
    // bağlam yoksa da bildirim gitsin
  }
  return {};
}

export async function reportWorkerFailure(queue: string, jobName: string | undefined, err: unknown, jobData?: unknown): Promise<void> {
  try {
    const h = humanizeFailure(queue, jobName, err, await lookupFailureContext(jobData));
    if (!h) return;
    await notifyOwner("urgent", h.text, { dedupeKey: h.dedupeKey, dedupeMs: h.dedupeMs });
  } catch (e) {
    console.warn("[failure-alerts] worker bildirimi gönderilemedi:", e instanceof Error ? sanitizeAlertText(e.message, 80) : "hata");
  }
}

/** Sorgu dizesi/parça atılmış yol: "/api/x?token=1" → "/api/x". */
export function cleanRoutePath(path: string | undefined): string {
  return (path ?? "").split(/[?#]/)[0].slice(0, 120) || "bilinmeyen";
}

export function siteErrorText(routePath: string, err: unknown): string {
  return `Site hatası: ${routePath} — ${sanitizeAlertText(err, 160)}`;
}

export async function reportSiteError(err: unknown, request: { path?: string }, context: { routePath?: string }): Promise<void> {
  try {
    const route = cleanRoutePath(context.routePath || request.path);
    const msg = sanitizeAlertText(err, 160);
    // Next'in kendi akış sinyalleri (yönlendirme / 404) hata değildir
    if (/^NEXT_(REDIRECT|NOT_FOUND)/.test(msg)) return;
    await notifyOwner("urgent", siteErrorText(route, err), {
      dedupeKey: `site.${route}.${alertHash(msg)}`,
      dedupeMs: ALERT_DEDUPE_MS,
    });
  } catch (e) {
    console.warn("[failure-alerts] site hatası bildirimi gönderilemedi:", e instanceof Error ? sanitizeAlertText(e.message, 80) : "hata");
  }
}

/** Tek ortak "failed" dinleyicisi: yalnız son denemede (yeniden denemeler gürültü yapmasın) bildirir. */
export function attachFailureAlert(worker: Worker): void {
  worker.on("failed", (job, err) => {
    const max = job?.opts?.attempts ?? 1;
    if (job && (job.attemptsMade ?? max) < max) return;
    void reportWorkerFailure(worker.name, job?.name, err, job?.data);
  });
}
