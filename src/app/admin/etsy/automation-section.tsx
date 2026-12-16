"use client";

import { useState } from "react";
import useSWR from "swr";

interface Store {
  id: string;
  name: string;
  category: string;
  subCategory: string;
  currency: string;
  paymentStatus: string;
  plan: string;
  automationActive: boolean;
  lastRunAt: string | null;
  user: { email: string };
}
interface Price { category: string; subCategory: string; priceTry: number | null; priceUsd: number | null }
const fetcher = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Veri alınamadı");
  return response.json();
};

function StoreAutomationRow({ store, price, refresh }: { store: Store; price?: Price; refresh: () => void }) {
  const [tryValue, setTryValue] = useState(price?.priceTry?.toString() ?? "");
  const [usdValue, setUsdValue] = useState(price?.priceUsd?.toString() ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function savePrice() {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/admin/etsy/pricing", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: store.category, subCategory: store.subCategory,
          priceTry: tryValue ? Number(tryValue.replace(",", ".")) : null,
          priceUsd: usdValue ? Number(usdValue.replace(",", ".")) : null }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Fiyat kaydedilemedi");
      setMessage("Fiyat kaydedildi"); refresh();
    } catch (err) { setMessage(err instanceof Error ? err.message : "Hata"); }
    finally { setBusy(false); }
  }

  async function setActive(active: boolean) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/admin/etsy/stores/${store.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentStatus: active ? "paid" : store.paymentStatus, plan: active ? "turbo" : store.plan,
          automationActive: active }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Mağaza güncellenemedi");
      setMessage(active ? "Üretim açıldı" : "Üretim durduruldu"); refresh();
    } catch (err) { setMessage(err instanceof Error ? err.message : "Hata"); }
    finally { setBusy(false); }
  }

  return <div className="rounded-lg border border-slate-700 p-3 text-sm">
    <div className="mb-2 font-semibold">{store.name} · {store.category} / {store.subCategory}</div>
    <div className="mb-2 text-xs text-slate-400">{store.user.email} · {store.paymentStatus} · {store.plan} · {store.automationActive ? "otomasyon açık" : "otomasyon kapalı"}</div>
    <div className="flex flex-wrap items-center gap-2">
      <label className="text-xs">TRY <input aria-label="TRY satış fiyatı" value={tryValue} onChange={(e) => setTryValue(e.target.value)} inputMode="decimal" className="ml-1 w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1" /></label>
      <label className="text-xs">USD <input aria-label="USD satış fiyatı" value={usdValue} onChange={(e) => setUsdValue(e.target.value)} inputMode="decimal" className="ml-1 w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1" /></label>
      <button disabled={busy} onClick={() => void savePrice()} className="rounded bg-slate-700 px-2 py-1 disabled:opacity-50">Fiyatı kaydet</button>
      <button disabled={busy} onClick={() => void setActive(!store.automationActive)} className="rounded bg-pink-700 px-2 py-1 disabled:opacity-50">
        {store.automationActive ? "Otomasyonu durdur" : "Ödeme onayla ve başlat"}
      </button>
    </div>
    {message && <p role="status" className="mt-2 text-xs text-amber-300">{message}</p>}
  </div>;
}

export function AutomationSection() {
  const { data: storeData, mutate: refreshStores, error } = useSWR<{ stores: Store[] }>("/api/admin/etsy/stores", fetcher);
  const { data: priceData, mutate: refreshPrices } = useSWR<{ prices: Price[] }>("/api/admin/etsy/pricing", fetcher);
  const prices = priceData?.prices ?? [];
  return <section className="mb-8 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
    <h2 className="mb-1 text-lg font-bold">Ürün üretimi ve paketler</h2>
    <p className="mb-4 text-sm text-slate-400">Önce satış fiyatını gir; ödeme onayından sonra mağaza otomatik üretime alınır.</p>
    {error && <p className="text-red-400">Mağazalar alınamadı.</p>}
    <div className="space-y-3">
      {(storeData && priceData ? storeData.stores : []).map((store) => <StoreAutomationRow key={store.id} store={store}
        price={prices.find((p) => p.category === store.category && p.subCategory === store.subCategory)}
        refresh={() => { void refreshStores(); void refreshPrices(); }} />)}
      {storeData?.stores.length === 0 && <p className="text-sm text-slate-500">Henüz Etsy mağazası yok.</p>}
    </div>
  </section>;
}
