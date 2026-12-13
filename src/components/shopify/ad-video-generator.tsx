"use client";

// Çok sahneli reklam videosu (oyuncusuz): ürün fotoğrafından 4 sahne + seslendirme.
import { useEffect, useState } from "react";
import { Loader2, Download, Megaphone } from "lucide-react";
import { SHOPIFY_ACCENT } from "@/components/shopify/shared";

interface AdVideoJob {
  id: string;
  status: string;
  step: string | null;
  voiceText: string | null;
  videoUrl: string | null;
  error: string | null;
}

const POLL_MS = 5000;

export function AdVideoGenerator({ listingId }: { listingId: string }) {
  const [price, setPrice] = useState<number | null>(null);
  const [job, setJob] = useState<AdVideoJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    fetch("/api/shopify/ad-video")
      .then((res) => (res.ok ? res.json() : null))
      .then((j) => {
        if (typeof j?.priceUsd === "number") setPrice(j.priceUsd);
      })
      .catch(() => {});
  }, []);

  // Ürün değişince eski sonucu temizle
  useEffect(() => {
    setJob(null);
    setErr("");
  }, [listingId]);

  // İş sürerken yokla — her yoklama işi bir adım ilerletir
  useEffect(() => {
    if (!job || job.status !== "processing") return;
    const t = setInterval(async () => {
      try {
        const res = await fetch(`/api/shopify/ad-video/${job.id}`);
        if (!res.ok) return;
        const j = await res.json();
        setJob(j.job);
      } catch { /* geçici — sonraki turda tekrar */ }
    }, POLL_MS);
    return () => clearInterval(t);
  }, [job]);

  async function generate() {
    if (!listingId) return;
    setBusy(true); setErr(""); setJob(null);
    try {
      const res = await fetch("/api/shopify/ad-video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId }),
      });
      const j = await res.json();
      if (!res.ok) { setErr(j.error ?? "Üretim başlatılamadı"); return; }

      const st = await fetch(`/api/shopify/ad-video/${j.jobId}`);
      const stJson = st.ok ? await st.json() : null;
      setJob(stJson?.job ?? { id: j.jobId, status: "processing", step: "Üretiliyor…", voiceText: null, videoUrl: null, error: null });
    } catch {
      setErr("Bağlantı hatası — tekrar dene");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="rounded-2xl p-4 sm:p-6"
      style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" }}
    >
      <p className="font-bold mb-1.5 flex items-center gap-2">
        <Megaphone className="h-4 w-4" style={{ color: SHOPIFY_ACCENT }} /> Reklam videosu üret (oyuncusuz)
      </p>
      <p className="text-slate-400 text-xs mb-4 leading-relaxed max-w-xl">
        Fotoğraf yüklemene gerek yok — AI ürün görselinden 4 sahnelik ~20 sn reklam videosu üretir
        (dikkat çekici açılış, yakın çekim, kullanım, çağrı) ve İngilizce seslendirir. Ücret kredi
        cüzdanından düşer; üretim başarısız olursa otomatik iade edilir.
      </p>

      {!listingId ? (
        <p className="text-slate-500 text-sm">Önce yukarıdan bir ürün seç.</p>
      ) : (
        <>
          <button
            onClick={generate}
            disabled={busy || job?.status === "processing"}
            className="px-5 py-3 sm:py-2.5 w-full sm:w-auto rounded-xl text-sm font-bold text-black disabled:opacity-50 inline-flex items-center justify-center gap-2"
            style={{ background: SHOPIFY_ACCENT }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Megaphone className="h-4 w-4" />}
            {busy ? "Başlatılıyor... (~30 sn)" : `Reklam Videosu Üret${price ? ` · $${price.toFixed(2)}` : ""}`}
          </button>
          {err && <p className="text-xs text-red-400 mt-3">{err}</p>}
          {job && <AdJobStatus job={job} />}
        </>
      )}
    </div>
  );
}

function AdJobStatus({ job }: { job: AdVideoJob }) {
  return (
    <div className="mt-5 pt-5 border-t border-white/5">
      {job.status === "processing" && (
        <div className="flex items-center gap-3 text-sm text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin" style={{ color: SHOPIFY_ACCENT }} />
          {job.step ?? "Üretiliyor…"}
        </div>
      )}
      {job.status === "failed" && (
        <p className="text-sm text-red-400">{job.error ?? "Üretim başarısız — kredin iade edildi."}</p>
      )}
      {job.status === "completed" && job.videoUrl && (
        <div className="space-y-3">
          <video src={job.videoUrl} controls playsInline className="w-full max-w-sm rounded-xl border border-white/10" />
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/shopify/ad-video/${job.id}/download`}
              className="inline-flex items-center gap-1.5 text-xs font-bold rounded-lg px-3.5 py-2.5 sm:py-2 text-black"
              style={{ background: SHOPIFY_ACCENT }}
            >
              <Download className="h-3.5 w-3.5" /> Videoyu İndir
            </a>
            <span className="text-xs text-slate-500">Meta/TikTok reklamında kullanmaya hazır.</span>
          </div>
          {job.voiceText && (
            <p className="text-xs text-slate-400 leading-relaxed max-w-xl">
              <span className="text-slate-300 font-semibold">Seslendirme:</span> {job.voiceText}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
