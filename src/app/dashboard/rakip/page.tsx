"use client";

// Rakip Mağazalar: ekle/sil, bulunan ürünler, CSV indir.

import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { Crosshair, Download, Trash2 } from "lucide-react";
import { fetcher } from "@/lib/fetcher";
import { C, inputStyle } from "../auto-upload/styles";
import { Inner, Panel, panelStyle, pillStyle, solidBtnStyle, Tag } from "../depot/ui";
import css from "./radar.module.css";

interface Store { id: string; sellerId: string; productCount: number }
interface Item {
  id: string; asin: string; title: string | null; imageUrl: string | null; amazonPrice: number | null;
  competitorPrice: number | null; soldCount: number | null; lastSoldAt: string | null;
  projectedProfit: number | null; sellers: string[]; uploaded: boolean;
}

const money = (v: number | null) => (v === null ? "-" : `$${v.toFixed(2)}`);
const muted = { color: C.muted, fontSize: 13, lineHeight: 1.55 } as const;
/** Radardaki mağaza noktalarının sabit yerleri (% sol, % üst); en çok 10 mağaza. */
const DOTS = [[50, 6], [81, 22], [93, 57], [74, 83], [44, 93], [17, 77], [7, 45], [23, 19], [69, 37], [30, 63]] as const;

export default function RivalStoresPage() {
  const stores = useSWR<{ data: Store[]; limit: number }>("/api/rival-stores", fetcher);
  const [page, setPage] = useState(1);
  const products = useSWR<{ data: Item[]; total: number; pageSize: number }>(`/api/rival-stores/products?page=${page}`, fetcher);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState("");

  const list = stores.data?.data ?? [];
  const total = products.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / (products.data?.pageSize ?? 25)));

  async function send(url: string, init: RequestInit): Promise<{ data?: { sellerId?: string } } | null> {
    setBusy(true);
    setError(null);
    setAdded("");
    try {
      const res = await fetch(url, init);
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "İşlem yapılamadı. Tekrar dene.");
        return null;
      }
      const body = (await res.json()) as { data?: { sellerId?: string } };
      setPage(1);
      await Promise.all([stores.mutate(), products.mutate()]);
      return body;
    } catch {
      setError("Bağlantı hatası. Tekrar dene.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    const ok = await send("/api/rival-stores", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seller: input }),
    });
    if (ok) {
      setInput("");
      setAdded(`${ok.data?.sellerId} eklendi`);
    }
  }

  return (
    <div style={{ color: C.text, maxWidth: 736, margin: "0 auto", width: "100%", minWidth: 0, overflowWrap: "anywhere" }}>
      <section style={panelStyle}>
        <div className={css.hero}>
          <div className={css.intro}>
            <h1 style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 22, fontWeight: 700, margin: 0 }}>
              <Crosshair size={22} color={C.accent} aria-hidden="true" /> Rakip Mağazalar
            </h1>
            <p style={{ ...muted, margin: "8px 0 14px" }}>
              ABD satıcıları ekle: adını yaz ya da bir ilanının linkini yapıştır. İlk sonuçlar birkaç gün sürebilir; satışı
              görülmeyen ya da Amazon&apos;da aynısı bulunmayan ürün gelmez. Otomatik yükleme açıksa bu ürünler önce yüklenir.
            </p>
            <form onSubmit={add} style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <label htmlFor="rival-seller" className={css.srOnly}>Satıcı adı ya da ilan linki</label>
              <input id="rival-seller" value={input} onChange={(e) => setInput(e.target.value)} maxLength={2000} required
                placeholder="Satıcı adı ya da bir ilan linki" autoComplete="off" autoCapitalize="none"
                style={{ ...inputStyle, flex: "1 1 180px", width: "auto", minWidth: 0, minHeight: 44 }} />
              <button type="submit" disabled={busy} style={{ ...solidBtnStyle, minHeight: 44 }}>Ekle</button>
            </form>
            {stores.data && <p style={{ ...muted, margin: "8px 0 0" }}>{list.length}/{stores.data.limit} mağaza</p>}
            <p role="status" style={{ color: C.success, fontSize: 13, margin: "4px 0 0" }}>{added}</p>
            {error && <p role="alert" style={{ color: C.danger, fontSize: 13, margin: "4px 0 0" }}>{error}</p>}
          </div>
          {/* Süs: noktalar yalnız gerçekten eklenmiş mağazalar */}
          <div className={css.radar} aria-hidden="true">
            <span className={css.sweep} />
            {DOTS.slice(0, list.length).map(([left, top]) => (
              <span key={`${left}-${top}`} className={css.dot} style={{ left: `${left}%`, top: `${top}%` }} />
            ))}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/ahtapot-gosteriyor.webp" alt="" width={640} height={640} className={css.mascot} />
          </div>
        </div>
      </section>

      <Panel title="Mağazalar">
        {stores.error && <p role="alert" style={{ color: C.danger, fontSize: 13 }}>Mağazalar yüklenemedi. Sayfayı yenile.</p>}
        <ul style={{ listStyle: "none", margin: "12px 0 0", padding: 0, display: "grid", gap: 8 }}>
          {list.map((s) => (
            <li key={s.id}>
              <Inner style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ fontSize: 14 }}>{s.sellerId}</b>
                  <span style={{ ...muted, display: "block" }}>{s.productCount} ürün bulundu</span>
                </span>
                <button type="button" disabled={busy} aria-label={`${s.sellerId} mağazasını sil`} style={pillStyle(false)}
                  onClick={() => void send(`/api/rival-stores/${s.id}`, { method: "DELETE" })}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </Inner>
            </li>
          ))}
        </ul>
        {stores.data && list.length === 0 && <p style={muted}>Henüz rakip mağaza eklemedin.</p>}
      </Panel>

      <Panel
        title={`Bulunan ürünler (${total})`}
        right={total > 0 ? (
          <a href="/api/rival-stores/export" download style={{ ...solidBtnStyle, textDecoration: "none" }}>
            <Download size={16} aria-hidden="true" /> CSV indir
          </a>
        ) : undefined}
      >
        {products.error && <p role="alert" style={{ color: C.danger, fontSize: 13 }}>{products.error.message}</p>}
        {products.isLoading && <p style={muted}>Yükleniyor…</p>}
        {products.data && total === 0 && <p style={muted}>Henüz ürün yok.</p>}
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
          {(products.data?.data ?? []).map((p) => (
            <li key={p.id}>
              <Inner style={{ display: "flex", gap: 12 }}>
                {p.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.imageUrl} alt="" width={64} height={64} loading="lazy" style={{ objectFit: "contain", borderRadius: 8, flexShrink: 0 }} />
                )}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <a href={`https://www.amazon.com/dp/${encodeURIComponent(p.asin)}`} target="_blank" rel="noreferrer" style={{ color: C.text, fontSize: 14, fontWeight: 600 }}>
                    {p.title ?? p.asin}
                  </a>
                  <p style={{ ...muted, margin: "4px 0" }}>
                    {p.asin} · Amazon {money(p.amazonPrice)} · Rakip {money(p.competitorPrice)} · Kâr ~{money(p.projectedProfit)}
                    <br />
                    {p.soldCount ?? "-"} satış · Son satış {p.lastSoldAt ? new Date(p.lastSoldAt).toLocaleDateString("tr-TR") : "-"} · {p.sellers.join(", ")}
                  </p>
                  <Tag tone={p.uploaded ? "good" : "plain"}>{p.uploaded ? "Yüklü" : "Henüz yüklenmedi"}</Tag>
                </div>
              </Inner>
            </li>
          ))}
        </ul>
        {pages > 1 && (
          <nav aria-label="Sayfalar" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 14 }}>
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} style={pillStyle(false)}>Önceki</button>
            <span style={muted}>{page}/{pages}</span>
            <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} style={pillStyle(false)}>Sonraki</button>
          </nav>
        )}
      </Panel>
    </div>
  );
}
