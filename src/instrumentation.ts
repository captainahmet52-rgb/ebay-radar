// Next.js 15 instrumentation: sunucuda yakalanmamış istek hataları sahibe Telegram'dan (ekip botu) gider.
// Yalnız nodejs runtime'ında çalışır; istek başlığı/çerez/sorgu dizesi/gövde ASLA mesaja girmez.

interface RequestInfo {
  path?: string;
  method?: string;
}
interface ErrorContext {
  routePath?: string;
  routeType?: string;
}

export async function onRequestError(err: unknown, request: RequestInfo, context: ErrorContext): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  try {
    const { reportSiteError } = await import("@/lib/ops/failure-alerts");
    await reportSiteError(err, { path: request?.path }, { routePath: context?.routePath });
  } catch {
    console.warn("[instrumentation] hata bildirimi gönderilemedi");
  }
}
