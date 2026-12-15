// Sahibe (ekip botundan) giden "bir şey bozuldu" bildirimleri:
//   - BullMQ worker işi kalıcı olarak başarısız oldu
//   - Next.js istek hatası (instrumentation.onRequestError)
// Hata bildirimi ASLA çağıranı bozmaz; token/e-posta/sorgu dizesi metne girmez.
import type { Worker } from "bullmq";
import { ALERT_DEDUPE_MS, alertHash, sanitizeAlertText } from "@/lib/ops/alert-text";
import { notifyOwner } from "@/lib/ops/notify";

export function workerFailureText(queue: string, jobName: string | undefined, err: unknown): string {
  const name = jobName && jobName !== queue ? `${queue}/${jobName}` : queue;
  return `${name} başarısız: ${sanitizeAlertText(err)}`;
}

export async function reportWorkerFailure(queue: string, jobName: string | undefined, err: unknown): Promise<void> {
  try {
    const msg = sanitizeAlertText(err);
    await notifyOwner("urgent", workerFailureText(queue, jobName, err), {
      dedupeKey: `worker.${queue}.${alertHash(msg)}`,
      dedupeMs: ALERT_DEDUPE_MS,
    });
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
    void reportWorkerFailure(worker.name, job?.name, err);
  });
}
