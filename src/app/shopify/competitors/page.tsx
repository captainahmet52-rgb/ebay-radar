"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, Search, ExternalLink, Clock, Layers, Lightbulb } from "lucide-react";
import { PageHeader, SHOPIFY_ACCENT } from "@/components/shopify/shared";

interface ListingRow {
  id: string;
  product: { title: string | null; imageUrl: string | null };
  shopifyAccount: { shopDomain: string };
}

interface CompetitorAd {
  id: string;
  pageName: string | null;
  bodyText: string | null;
  linkTitle: string | null;
  adLibraryUrl: string | null;
  daysRunning: number;
  variations: number;
}

interface Analysis {
  summary: string;
  hooks: string[];
  angles: string[];
  offers: string[];
  recommendations: string[];
}

interface Scan {
  id: string;
  keyword: string;
  status: string;
  ads: CompetitorAd[];
  analysis: Analysis | null;
  error: string | null;
}

const POLL_MS = 5000;
const CARD_STYLE = { background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" };

export default function CompetitorsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center gap-2 text-slate-400 py-16 justify-center text-sm">
          <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor...
        </div>
      }
    >
      <CompetitorsContent />
    </Suspense>
  );
}

function CompetitorsContent() {
  const preselected = useSearchParams().get("listing");
  const [listings, setListings] = useState<ListingRow[] | null>(null);
  const [selectedId, setSelectedId] = useState(preselected ?? "");
  const [keyword, setKeyword] = useState("");
  const [price, setPrice] = useState<number | null>(null);
  const [scan, setScan] = useState<Scan | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    fetch("/api/shopify/listings")
      .then((res) => (res.ok ? res.json() : { listings: [] }))
      .then((j) => setListings(j.listings ?? []))
      .catch(() => setListings([]));
    fetch("/api/shopify/competitor-ads")
      .then((res) => (res.ok ? res.json() : null))
      .then((j) => { if (typeof j?.priceUsd === "number") setPrice(j.priceUsd); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!scan || (scan.status !== "scanning" && scan.status !== "analyzing")) return;
    const t = setInterval(async () => {
      try {
        const res = await fetch(`/api/shopify/competitor-ads/${scan.id}`);
        if (!res.ok) return;
        setScan((await res.json()).scan);
      } catch { /* geçici — sonraki turda tekrar */ }
    }, POLL_MS);
    return () => clearInterval(t);
  }, [scan]);

  async function start() {
    if (!selectedId) return;
    setBusy(true); setErr(""); setScan(null);
    try {
      const res = await fetch("/api/shopify/competitor-ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId: selectedId, keyword: keyword.trim() || undefined }),
      });
      const j = await res.json();
      if (!res.ok) { setErr(j.error ?? "Tarama başlatılamadı"); return; }
      const st = await fetch(`/api/shopify/competitor-ads/${j.scanId}`);
      const stJson = st.ok ? await st.json() : null;
      setScan(stJson?.scan ?? { id: j.scanId, keyword, status: "scanning", ads: [], analysis: null, error: null });
    } catch {
      setErr("Bağlantı hatası — tekrar dene");
    } finally {
      setBusy(false);
    }
  }

  const running = scan?.status === "scanning" || scan?.status === "analyzing";

  return (
    <>
      <PageHeader
        title="Rakip Reklamlar"
        subtitle="Ürününü seç — ABD'de Facebook/Instagram'da şu an yayında olan rakip reklamları bulalım, en uzun süredir yayında olanları (kâr edenleri) sıralayalım ve AI ne yapman gerektiğini özetlesin."
      />

      <div className="space-y-6 max-w-4xl">
        <div className="rounded-2xl p-4 sm:p-6" style={CARD_STYLE}>
          <p className="font-bold mb-4 flex items-center gap-2">
            <Search className="h-4 w-4" style={{ color: SHOPIFY_ACCENT }} /> Rakip taraması
          </p>

          {listings === null ? (
            <div className="flex items-center gap-2 text-slate-400 py-4 text-sm">
              <Loader2 className="h-4 w-4 animate-spin" /> Ürünlerin yükleniyor...
            </div>
          ) : listings.length === 0 ? (
            <p className="text-slate-500 text-sm">
              Henüz yüklenmiş ürünün yok — önce depodan mağazana ürün yükle.
            </p>
          ) : (
            <div className="space-y-2">
              <select
                value={selectedId}
                onChange={(e) => { setSelectedId(e.target.value); setScan(null); setErr(""); }}
                className="w-full min-w-0 rounded-xl px-4 py-3 sm:py-2.5 text-sm bg-white/5 border border-white/10 outline-none focus:border-lime-500/50 text-white [&>option]:bg-slate-900"
              >
                <option value="">Ürün seç...</option>
                {listings.map((l) => (
                  <option key={l.id} value={l.id}>
                    {(l.product.title ?? "Ürün").slice(0, 70)} — {l.shopifyAccount.shopDomain}
                  </option>
                ))}
              </select>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  maxLength={80}
                  placeholder="Arama terimi (İngilizce, ör. posture corrector) — boş bırakırsan otomatik"
                  className="flex-1 min-w-0 rounded-xl px-4 py-3 sm:py-2.5 text-sm bg-white/5 border border-white/10 outline-none focus:border-lime-500/50 text-white placeholder:text-slate-600"
                />
                <button
                  onClick={start}
                  disabled={busy || running || !selectedId}
                  className="px-5 py-3 sm:py-2.5 rounded-xl text-sm font-bold text-black disabled:opacity-50 inline-flex items-center justify-center gap-2"
                  style={{ background: SHOPIFY_ACCENT }}
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  {busy ? "Başlatılıyor..." : `Rakipleri Tara${price ? ` · $${price.toFixed(2)}` : ""}`}
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Ücret kredi cüzdanından düşer; tarama teknik bir hatayla başarısız olursa otomatik iade edilir.
              </p>
            </div>
          )}
          {err && <p className="text-xs text-red-400 mt-3">{err}</p>}
        </div>

        {scan && <ScanResult scan={scan} />}
      </div>
    </>
  );
}

function ScanResult({ scan }: { scan: Scan }) {
  if (scan.status === "scanning" || scan.status === "analyzing") {
    return (
      <div className="rounded-2xl p-4 sm:p-6 flex items-center gap-3 text-sm text-slate-300" style={CARD_STYLE}>
        <Loader2 className="h-4 w-4 animate-spin" style={{ color: SHOPIFY_ACCENT }} />
        {scan.status === "scanning"
          ? `"${scan.keyword}" için reklam kütüphanesi taranıyor… (1-3 dk)`
          : "Reklamlar analiz ediliyor…"}
      </div>
    );
  }
  if (scan.status === "failed") {
    return <p className="text-sm text-red-400">{scan.error ?? "Tarama başarısız — kredin iade edildi."}</p>;
  }

  return (
    <div className="space-y-4">
      {scan.ads.length === 0 ? (
        <div className="rounded-2xl p-4 sm:p-6 text-sm text-slate-300" style={CARD_STYLE}>
          &quot;{scan.keyword}&quot; için ABD&apos;de şu an yayında reklam bulunamadı — bu terimde rekabet düşük
          olabilir ya da farklı bir terim denemelisin.
        </div>
      ) : (
        <>
          {scan.analysis && <AnalysisView analysis={scan.analysis} />}
          <AdList keyword={scan.keyword} ads={scan.ads} />
        </>
      )}
    </div>
  );
}

function AnalysisView({ analysis }: { analysis: Analysis }) {
  const blocks: { title: string; items: string[] }[] = [
    { title: "Rakiplerin açılış kancaları", items: analysis.hooks },
    { title: "Satış açıları", items: analysis.angles },
    { title: "Teklifler", items: analysis.offers },
  ];
  return (
    <div className="rounded-2xl p-4 sm:p-5 space-y-4" style={{ background: `${SHOPIFY_ACCENT}0d`, border: `1px solid ${SHOPIFY_ACCENT}26` }}>
      <div>
        <p className="text-[10.5px] font-bold uppercase tracking-wide mb-2" style={{ color: SHOPIFY_ACCENT }}>
          AI rakip özeti
        </p>
        <p className="text-sm text-slate-200 leading-relaxed">{analysis.summary}</p>
      </div>
      {blocks.filter((b) => b.items.length > 0).map((b) => (
        <div key={b.title}>
          <p className="text-xs font-bold text-slate-300 mb-1.5">{b.title}</p>
          <ul className="space-y-1 text-xs text-slate-400 list-disc pl-4">
            {b.items.map((t, i) => <li key={i}>{t}</li>)}
          </ul>
        </div>
      ))}
      <div className="rounded-xl p-4 bg-black/30 border border-white/10">
        <p className="text-xs font-bold text-slate-200 mb-2 flex items-center gap-1.5">
          <Lightbulb className="h-3.5 w-3.5" style={{ color: SHOPIFY_ACCENT }} /> Senin reklamın için öneriler
        </p>
        <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
          {analysis.recommendations.map((t, i) => <li key={i}>{t}</li>)}
        </ul>
      </div>
    </div>
  );
}

function AdList({ keyword, ads }: { keyword: string; ads: CompetitorAd[] }) {
  return (
    <div className="rounded-2xl p-4 sm:p-5" style={CARD_STYLE}>
      <p className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500 mb-3">
        &quot;{keyword}&quot; · {ads.length} reklam · en uzun süredir yayında olan önce
      </p>
      <div className="space-y-2.5">
        {ads.map((ad) => (
          <div key={ad.id} className="rounded-xl p-3.5 bg-black/30 border border-white/10">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2 mb-1.5">
              <p className="text-xs font-bold text-slate-200 truncate min-w-0">{ad.pageName ?? "Bilinmeyen sayfa"}</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400 sm:flex-shrink-0">
                <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {ad.daysRunning} gün</span>
                {ad.variations > 1 && (
                  <span className="inline-flex items-center gap-1"><Layers className="h-3 w-3" /> {ad.variations} varyasyon</span>
                )}
                {ad.adLibraryUrl && (
                  <a href={ad.adLibraryUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-white">
                    <ExternalLink className="h-3 w-3" /> Gör
                  </a>
                )}
              </div>
            </div>
            {ad.linkTitle && <p className="text-xs text-slate-300 font-medium">{ad.linkTitle}</p>}
            {ad.bodyText && <p className="text-xs text-slate-400 leading-relaxed mt-1 line-clamp-3">{ad.bodyText}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}
