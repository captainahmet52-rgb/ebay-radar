"use client";
import { useState } from "react";
import useSWR from "swr";

interface ShipTo {
  name: string | null; line1: string | null; line2: string | null;
  city: string | null; state: string | null; zip: string | null;
  country: string | null; phone: string | null;
}
interface FOrder {
  id: string;
  ebayOrderId: string | null;
  managedStatus: string;
  soldPrice: number | null;
  sourceCostUsd: number | null;
  markupUsd: number;
  amazonTrackingNo: string | null;
  amazonOrderId: string | null;
  autoOrderError: string | null;
  trackingNumber: string | null;
  asin: string | null;
  title: string | null;
  amazonUrl: string | null;
  store: string | null;
  userEmail: string | null;
  userBalance: number;
  shipTo: ShipTo;
  createdAt: string;
}

const fetcher = (url: string) =>
  fetch(url).then((r) => r.json()) as Promise<{ data: FOrder[]; defaultMarkup: number }>;

const STATUS_LABEL: Record<string, string> = {
  awaiting_admin: "🔵 Admin: Amazon'dan al + bilgileri gir",
  bot_placing: "🤖 Sipariş botu veriyor",
  bot_check: "⚠️ Bot sonucu okuyamadı — Amazon'da kontrol et (bot taraması bulursa kendiliğinden düzelir)",
  awaiting_order_payment: "🟡 Kullanıcı sipariş ödemesi bekleniyor",
  awaiting_tracking_payment: "🟠 Kullanıcı ödedi — Amazon takip no bekleniyor",
  awaiting_ebay_push: "🟢 Takip kaydedildi — eBay'e yükleme bekliyor",
  completed: "✅ Tamamlandı — eBay'e yüklendi",
};

function addrText(s: ShipTo): string {
  return [s.name, s.line1, s.line2, [s.city, s.state, s.zip].filter(Boolean).join(" "), s.country, s.phone]
    .filter(Boolean).join(", ");
}

export default function AdminFulfillmentPage() {
  const { data, mutate, isLoading } = useSWR("/api/admin/fulfillment", fetcher, { refreshInterval: 30000 });
  const orders = data?.data ?? [];
  const [forms, setForms] = useState<Record<string, { cost: string; markup: string; tracking: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);

  function setF(id: string, k: "cost" | "markup" | "tracking", v: string) {
    setForms((p) => {
      const cur = p[id] ?? { cost: "", markup: String(data?.defaultMarkup ?? 1), tracking: "" };
      return { ...p, [id]: { ...cur, [k]: v } };
    });
  }

  async function submit(o: FOrder) {
    const f = forms[o.id] ?? { cost: "", markup: String(o.markupUsd), tracking: "" };
    if (!f.cost || Number.isNaN(Number(f.cost))) { alert("Amazon maliyeti gir"); return; }
    setBusy(o.id);
    try {
      const res = await fetch("/api/admin/fulfillment", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: o.id,
          sourceCostUsd: Number(f.cost),
          markupUsd: f.markup ? Number(f.markup) : undefined,
          amazonTrackingNo: f.tracking || undefined,
        }),
      });
      if (res.ok) mutate();
      else alert((await res.json()).error ?? "Hata");
    } finally {
      setBusy(null);
    }
  }

  async function saveTracking(o: FOrder) {
    const tracking = forms[o.id]?.tracking?.trim();
    if (!tracking) { alert("Amazon takip numarasını gir"); return; }
    setBusy(o.id);
    try {
      const res = await fetch("/api/admin/fulfillment", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: o.id, amazonTrackingNo: tracking }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) alert(j.error ?? "Hata");
      else if (j.tracking === "unknown_carrier") alert("Kaydedildi ama kargo firması numaradan anlaşılamadı — kullanıcı panelden elle girmeli");
      else if (j.tracking === "needs_conversion") alert("Amazon kodu (TBA) kaydedildi ama eBay'e gönderilmedi — buraya Aquiline numarası gelince sahibi Siparişler > Takip Gir'den girmeli");
      mutate();
    } finally {
      setBusy(null);
    }
  }

  function copy(t: string) { navigator.clipboard.writeText(t); }

  return (
    <div className="max-w-4xl">
      <h1 className="text-xl font-bold mb-1">Sipariş Havuzu (Managed Fulfillment)</h1>
      <p className="text-sm text-slate-400 mb-5">
        Sipariş gelir → adresi al, Amazon&apos;dan o adrese sipariş ver → maliyet + Amazon takip no gir.
        Kullanıcı tutarı öder (Amazon maliyeti + $1 hizmet). Amazon takip no&apos;yu girdiğin an (ödemeden önce ya da sonra) numara ücretsiz eBay&apos;e yüklenir.
      </p>

      <div className="mb-5 rounded-xl border border-violet-500/30 bg-violet-500/10 p-4 text-sm text-slate-300 space-y-1">
        <p className="font-semibold text-white">🤖 Sipariş Botu (VDS)</p>
        <p>
          &quot;Siparişi bot versin&quot; diyen müşterilerin siparişlerini bot verir: cüzdandan Amazon tutarı + $1 alınır,
          takip numarası kendiliğinden eBay&apos;e yüklenir. US botu amazon.com, UK botu amazon.co.uk ürünlerini verir (iki ayrı VDS); diğer ülkeler burada kalır.
        </p>
        <p className="text-xs text-slate-400">
          Kurulum: VDS&apos;teki Chrome&apos;da şirket Amazon hesabına gir → zip&apos;i indir, klasöre aç → chrome://extensions →
          Geliştirici modu → &quot;Paketlenmemiş öğe yükle&quot; → botta önce hangi Amazon (US/UK) olduğunu seç, admin hesabının eklenti anahtarını gir, &quot;Bot çalışsın&quot;ı işaretle. (v1.3.0)
        </p>
        <a href="/lean-order-bot.zip" download className="inline-block mt-1 text-xs px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white">
          Bot eklentisini indir (.zip)
        </a>
      </div>

      {isLoading ? (
        <p className="text-slate-400 text-sm">Yükleniyor…</p>
      ) : orders.length === 0 ? (
        <p className="text-slate-500 text-sm">Bekleyen sipariş yok. 🎉</p>
      ) : (
        <div className="space-y-3">
          {orders.map((o) => (
            <div key={o.id} className="p-4 rounded-xl border border-slate-700/50 bg-slate-900/60 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="min-w-0 break-words">
                  <p className="text-white font-semibold text-sm">{o.title ?? o.asin ?? "—"}</p>
                  <p className="text-xs text-slate-400">
                    Satış: ${o.soldPrice?.toFixed(2) ?? "—"} · Mağaza: {o.store ?? "—"} · {o.userEmail} (bakiye ${o.userBalance.toFixed(2)})
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{STATUS_LABEL[o.managedStatus] ?? o.managedStatus}</p>
                  {o.amazonOrderId && <p className="text-[11px] text-slate-400">Amazon sipariş: <span className="font-mono">{o.amazonOrderId}</span></p>}
                  {o.autoOrderError && <p className="text-[11px] text-amber-400">{o.autoOrderError}</p>}
                </div>
                {o.amazonUrl && (
                  <a href={o.amazonUrl} target="_blank" rel="noreferrer"
                    className="self-start text-xs px-3 py-2 sm:py-1.5 rounded-lg bg-amber-500/20 text-amber-300 whitespace-nowrap hover:bg-amber-500/30">
                    Amazon&apos;da Aç ↗
                  </a>
                )}
              </div>

              {/* Alıcı adresi */}
              <div className="text-xs bg-slate-800/60 rounded-lg p-2.5 flex items-start justify-between gap-2">
                <span className="text-slate-300 min-w-0 break-words">📦 {addrText(o.shipTo) || "Adres yok (eBay'den gelmedi)"}</span>
                {addrText(o.shipTo) && (
                  <button onClick={() => copy(addrText(o.shipTo))} className="text-violet-400 hover:underline whitespace-nowrap">Kopyala</button>
                )}
              </div>

              {/* Admin formu — sadece awaiting_admin'de */}
              {o.managedStatus === "awaiting_admin" ? (
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Amazon maliyeti ($)</label>
                    <input type="number" value={forms[o.id]?.cost ?? ""} onChange={(e) => setF(o.id, "cost", e.target.value)}
                      className="w-28 bg-slate-800 border border-slate-700/50 rounded px-2 py-1.5 text-sm" />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Hizmet bedeli ($)</label>
                    <input type="number" value={forms[o.id]?.markup ?? String(o.markupUsd)} onChange={(e) => setF(o.id, "markup", e.target.value)}
                      className="w-20 bg-slate-800 border border-slate-700/50 rounded px-2 py-1.5 text-sm" />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Amazon takip no</label>
                    <input value={forms[o.id]?.tracking ?? ""} onChange={(e) => setF(o.id, "tracking", e.target.value)}
                      className="w-44 max-w-full bg-slate-800 border border-slate-700/50 rounded px-2 py-1.5 text-sm font-mono" />
                  </div>
                  <button onClick={() => submit(o)} disabled={busy === o.id}
                    className="px-4 py-2.5 sm:py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm disabled:opacity-50">
                    {busy === o.id ? "…" : "Kullanıcıya Gönder"}
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-xs text-slate-400">
                    Maliyet: ${o.sourceCostUsd?.toFixed(2)} + hizmet ${o.markupUsd.toFixed(2)} · Amazon takip: {o.amazonTrackingNo ?? "—"}
                    {o.trackingNumber && <> · ✅ eBay takip: <span className="font-mono text-emerald-400">{o.trackingNumber}</span></>}
                  </div>
                  {!o.trackingNumber && !o.managedStatus.startsWith("bot_") && (
                    <div className="flex flex-wrap items-end gap-2">
                      <input
                        value={forms[o.id]?.tracking ?? ""}
                        onChange={(e) => setF(o.id, "tracking", e.target.value)}
                        placeholder={o.amazonTrackingNo ? "Takip no'yu düzelt" : "Amazon takip no (kargoya verilince)"}
                        aria-label="Amazon takip numarası"
                        className="w-56 max-w-full bg-slate-800 border border-slate-700/50 rounded px-2 py-1.5 text-sm font-mono"
                      />
                      <button onClick={() => saveTracking(o)} disabled={busy === o.id}
                        className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs disabled:opacity-50">
                        {busy === o.id ? "…" : "Takibi kaydet"}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
