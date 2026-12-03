// fal CDN'deki bitmiş videoyu indirip faststart uygulayarak dosya olarak döner
// (UGC ve reklam videosu indirme uçları ortak kullanır — yerel depolama gerekmez).
import { NextResponse } from "next/server";
import { faststart } from "@/lib/ugc-video/faststart";

export async function videoDownloadResponse(videoUrl: string, filename: string, logTag: string): Promise<NextResponse> {
  try {
    const res = await fetch(videoUrl, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`Kaynak ${res.status} döndü`);

    const optimized = faststart(Buffer.from(await res.arrayBuffer()));
    return new NextResponse(new Uint8Array(optimized), {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    console.error(`[${logTag}]`, err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Video indirilemedi — tekrar dene" }, { status: 502 });
  }
}
