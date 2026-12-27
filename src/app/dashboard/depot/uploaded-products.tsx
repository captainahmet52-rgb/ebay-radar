"use client";

import { useEffect, useState } from "react";
import { Package } from "lucide-react";
import { listingStatusTr } from "@/lib/auto-upload-view";
import { Inner, Panel, Tag, pillStyle } from "./ui";
import { C } from "../auto-upload/styles";

/** Depo pazarı (Product.amazonMarket) → Amazon alan adı ve para simgesi. */
const AMAZON_SITE: Record<string, { host: string; symbol: string }> = {
  US: { host: "www.amazon.com", symbol: "$" },
  UK: { host: "www.amazon.co.uk", symbol: "£" },
  DE: { host: "www.amazon.de", symbol: "€" },
  AU: { host: "www.amazon.com.au", symbol: "A$" },
};

type Row = { id: string; status: string; createdAt: string; product: { asin: string; title: string; imageUrl: string | null; amazonPrice: number | null; amazonMarket: string } };
type Result = { data: Row[]; meta: { page: number; total: number; totalPages: number } };

export function UploadedProducts() {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    setError(false);
    fetch(`/api/listings?page=${page}&limit=10`).then((r) => r.ok ? r.json() : Promise.reject())
      .then((v: Result) => { if (live) setResult(v); }).catch(() => { if (live) setError(true); });
    return () => { live = false; };
  }, [page]);
  const total = result?.meta.total ?? 0;
  return <Panel title="Yüklenen ürünler" right={`${total} toplam`}>
    {error ? <p style={{ color: C.danger, fontSize: 13 }}>Ürünler yüklenemedi. Yeniden deneyin.</p> : result?.data.length ? <div style={{ display: "grid", gap: 8 }}>
      {result.data.map((row) => {
        const site = AMAZON_SITE[row.product.amazonMarket.toUpperCase()] ?? AMAZON_SITE.US;
        const url = `https://${site.host}/dp/${encodeURIComponent(row.product.asin)}`;
        const cost = row.product.amazonPrice == null ? "Maliyet yok" : `${site.symbol}${row.product.amazonPrice.toFixed(2)}`;
        return <Inner key={row.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: 10 }}>
          {row.product.imageUrl ? <img src={row.product.imageUrl} alt="" width={68} height={68} style={{ width: 68, height: 68, objectFit: "contain", background: "#fff", padding: 4, borderRadius: 14, flex: "0 0 68px" }} /> : <span style={{ width: 68, height: 68, display: "grid", placeItems: "center", color: C.muted, flex: "0 0 68px" }}><Package size={22} /></span>}
          <div style={{ minWidth: 0, flex: 1 }}><div title={row.product.title} style={{ color: C.text, fontSize: 14, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.product.title}</div><div style={{ color: C.muted, fontSize: 12, marginTop: 4, overflowWrap: "anywhere" }}><span style={{ fontFamily: "monospace" }}>{row.product.asin}</span> · {cost} · {new Date(row.createdAt).toLocaleDateString("tr-TR")}</div></div>
          <div style={{ display: "grid", justifyItems: "end", gap: 6, flex: "0 0 auto" }}><Tag>{listingStatusTr(row.status)}</Tag><a href={url} target="_blank" rel="noopener noreferrer" style={{ color: C.accent, fontSize: 12, textDecoration: "none" }}>Amazon ↗</a></div>
        </Inner>;
      })}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}><button type="button" style={{ ...pillStyle(false), opacity: page <= 1 ? 0.4 : 1 }} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Önceki</button><span style={{ color: C.muted, fontSize: 12 }}>{page} / {Math.max(1, result.meta.totalPages)}</span><button type="button" style={{ ...pillStyle(false), opacity: page >= result.meta.totalPages ? 0.4 : 1 }} disabled={page >= result.meta.totalPages} onClick={() => setPage((p) => p + 1)}>Sonraki</button></div>
    </div> : result ? <p style={{ color: C.muted, fontSize: 13 }}>Henüz ürün yüklenmedi. Otomasyonu başlatınca yüklenen ürünler burada görünür.</p> : <p style={{ color: C.muted, fontSize: 13 }}>Yükleniyor…</p>}
  </Panel>;
}
