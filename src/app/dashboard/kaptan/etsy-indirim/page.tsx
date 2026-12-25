"use client";

// Kaptan Paneli → Etsy indirim takip: Etsy Arayıcı eklentisinin ürünleri (sıra, indirim, satış) ve arayıcıların durumu.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CARD, GRADIENT_BTN, INPUT } from "../_components/ui";

interface Check {
  keyword: string;
  status: string;
  rank: number | null;
  page: number | null;
  adPosition: number | null;
  saleActive: boolean | null;
  salePercent: number | null;
  saleHoursLeft: number | null;
  cartCount: number | null;
  shopSales: number | null;
  error: string | null;
  checkedAt: string;
}
interface Item { id: string; listingId: string; title: string | null; shopName: string | null; keywords: string[]; active: boolean; last: Check | null }
interface Agent { id: string; name: string; status: string; online: boolean; lastSeenAt: string | null; nextRunAt: string | null; runRequested: boolean; today: number; lastError: string | null; note: string | null }
interface Data { items: Item[]; total: number; pageSize: number; agents: Agent[] }

const API = "/api/kaptan/etsy-rank";
const LINK_BTN = "text-xs font-semibold text-cyan-300 underline";
const fmt = (n: number | null) => (n === null ? "okunamadı" : n.toLocaleString("tr-TR"));
const when = (d: string | null) => (d ? new Date(d).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" }) : "—");

function rankText(c: Check) {
  if (c.status === "found") return `${c.rank}. sıra (sayfa ${c.page})`;
  if (c.status === "ad_only") return `yalnız reklam (${c.adPosition}.)`;
  return c.status === "not_found" ? "bulunamadı" : "okunamadı";
}
function saleText(c: Check) {
  if (c.saleActive === null) return "okunamadı";
  if (!c.saleActive) return "indirim yok";
  return `%${c.salePercent ?? "?"}${c.saleHoursLeft === null ? "" : ` · ${Math.round(c.saleHoursLeft)} saat kaldı`}`;
}

function AgentNote({ agent }: { agent: Agent }) {
  const [note, setNote] = useState(agent.note ?? "");
  const [state, setState] = useState("");
  async function save() {
    setState("Kaydediliyor…");
    const r = await fetch(`/api/kaptan/agents/${agent.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note }) }).catch(() => null);
    setState(r?.ok ? "Kaydedildi" : "Kaydedilemedi, tekrar dene");
  }
  return (
    <div className="basis-full space-y-2">
      <textarea aria-label={`${agent.name} notu`} rows={2} maxLength={500} className={INPUT} placeholder="Notun: IP adresi, port, hangi VDS, hangi Chrome profili (şifre yazma)" value={note} onChange={(e) => { setNote(e.target.value); setState(""); }} />
      <button className={GRADIENT_BTN} onClick={() => void save()}>Notu kaydet</button>
      {state && <span role="status" className="ml-2 text-xs text-slate-400">{state}</span>}
    </div>
  );
}

export default function EtsyIndirimPage() {
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<"urunler" | "arayicilar">("urunler");
  const [page, setPage] = useState(1);
  const [msg, setMsg] = useState<string | null>(null);
  const [add, setAdd] = useState({ links: "", keywords: "" });

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${API}?page=${page}`, { cache: "no-store" });
      if (!r.ok) throw new Error();
      setData((await r.json()) as Data);
    } catch {
      setMsg("Liste alınamadı");
    }
  }, [page]);

  useEffect(() => {
    void load();
  }, [load]);

  async function send(method: string, body?: object, query = "") {
    setMsg(null);
    const r = await fetch(`${API}${query}`, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { added?: number; existing?: number; error?: string } | null;
    if (!r?.ok) {
      setMsg(j?.error ?? "Olmadı, tekrar dene");
      return null;
    }
    void load();
    return j;
  }

  async function addProducts() {
    const j = await send("POST", add);
    if (!j) return;
    setMsg(`${j.added} ürün eklendi${j.existing ? `, ${j.existing} ürün zaten vardı` : ""}`);
    setAdd({ links: "", keywords: "" });
  }

  function editKeywords(t: Item) {
    const keywords = window.prompt("Arama kelimeleri (virgülle ayır)", t.keywords.join(", "));
    if (keywords !== null) void send("PATCH", { id: t.id, keywords });
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-5">
      <div className="flex gap-2">
        {([["urunler", `Ürünler (${data?.total ?? 0})`], ["arayicilar", `Arayıcılar (${data?.agents.length ?? 0})`]] as const).map(([key, label]) => (
          <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)} className={`text-sm font-semibold px-4 py-2 rounded-full border ${tab === key ? "border-cyan-400/50 text-white bg-cyan-600/30" : "border-slate-700 text-slate-400"}`}>
            {label}
          </button>
        ))}
      </div>
      {msg && <p role="status" className="text-sm text-amber-300">{msg}</p>}

      {tab === "arayicilar" && (
        <div className={`${CARD} space-y-3`}>
          <p className="text-sm text-slate-400">
            Yeni arayıcı için <Link href="/dashboard/kaptan/eklentiler" className="underline text-cyan-300">Eklentiler</Link> sayfasından &quot;Etsy indirim takip&quot; türünde kod al.
          </p>
          {data?.agents.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-3 text-sm">
              <span className={a.online ? "text-emerald-300" : "text-rose-300"}>{a.online ? "Çalışıyor" : "Kapalı"}</span>
              <b>{a.name}</b>
              <span className="text-slate-400">son sinyal {when(a.lastSeenAt)} · sonraki tur {when(a.nextRunAt)} · bugün {a.today} arama</span>
              {a.status !== "active" && <span className="text-amber-300">{a.status === "disabled" ? "durduruldu" : "Etsy doğrulaması bekliyor"}</span>}
              {a.lastError && <span className="text-amber-300 break-all">{a.lastError}</span>}
              <button className={GRADIENT_BTN} disabled={a.runRequested || a.status !== "active"} onClick={() => void send("POST", { runAgentId: a.id })}>
                {a.runRequested ? "5 dk içinde başlar" : "Şimdi çalıştır"}
              </button>
              <AgentNote agent={a} />
            </div>
          ))}
        </div>
      )}

      {tab === "urunler" && (
        <>
          <div className={`${CARD} space-y-2`}>
            <h2 className="font-bold">Ürün ekle</h2>
            <textarea aria-label="Etsy ürün linkleri" rows={3} className={INPUT} placeholder="Her satıra bir Etsy ürün linki" value={add.links} onChange={(e) => setAdd({ ...add, links: e.target.value })} />
            <input aria-label="Arama kelimeleri" className={INPUT} placeholder="Arama kelimeleri (virgülle ayır, en çok 10)" value={add.keywords} onChange={(e) => setAdd({ ...add, keywords: e.target.value })} />
            <button className={GRADIENT_BTN} disabled={!add.links.trim() || !add.keywords.trim()} onClick={() => void addProducts()}>Takibe ekle</button>
          </div>

          <div className={`${CARD} space-y-3`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-slate-400">
                  <tr><th className="py-1">Ürün</th><th>Aranan kelime</th><th>Sıra</th><th>İndirim</th><th>Sepette</th><th>Mağaza satışı</th><th>Son bakış</th><th /></tr>
                </thead>
                <tbody>
                  {data?.items.map((t) => (
                    <tr key={t.id} className={`border-t border-slate-800 align-top ${t.active ? "" : "opacity-50"}`}>
                      <td className="py-2 pr-3 max-w-xs">
                        <a href={`https://www.etsy.com/listing/${t.listingId}`} target="_blank" rel="noreferrer" className="underline">{t.title ?? t.listingId}</a>
                        {t.shopName && <p className="text-xs text-slate-400">{t.shopName}</p>}
                      </td>
                      <td className="pr-3">{t.last?.keyword ?? t.keywords.join(", ")}</td>
                      {t.last ? (
                        <>
                          <td className="pr-3">{rankText(t.last)}{t.last.error && <p className="text-xs text-amber-300 break-all">{t.last.error}</p>}</td>
                          <td className="pr-3">{saleText(t.last)}</td>
                          <td className="pr-3">{t.last.cartCount ?? "—"}</td>
                          <td className="pr-3">{fmt(t.last.shopSales)}</td>
                          <td className="pr-3">{when(t.last.checkedAt)}</td>
                        </>
                      ) : (
                        <td colSpan={5} className="text-slate-400">henüz bakılmadı</td>
                      )}
                      <td className="space-x-2 whitespace-nowrap">
                        <button className={LINK_BTN} onClick={() => editKeywords(t)}>Kelimeler</button>
                        <button className={LINK_BTN} onClick={() => void send("PATCH", { id: t.id, active: !t.active })}>{t.active ? "Durdur" : "Devam et"}</button>
                        <button className={LINK_BTN} onClick={() => window.confirm("Ürün ve geçmişi silinsin mi?") && void send("DELETE", undefined, `?id=${t.id}`)}>Sil</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center gap-3 text-sm">
              <button className={GRADIENT_BTN} disabled={page <= 1} onClick={() => setPage(page - 1)}>Önceki</button>
              <span className="text-slate-400">{page} / {pages}</span>
              <button className={GRADIENT_BTN} disabled={page >= pages} onClick={() => setPage(page + 1)}>Sonraki</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
