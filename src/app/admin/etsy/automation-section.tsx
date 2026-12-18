"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { ETSY_PLAN_LIST, ETSY_EXTRA_IMAGES_USD, etsyMonthlyPrice, type EtsyPlanId } from "@/lib/etsy/plans";
import { ETSY_CATALOG, ETSY_CUSTOM_CATEGORY } from "@/lib/etsy-catalog";
import { estimateEtsyCatalogProfit } from "@/lib/etsy/catalog-profit";

interface Store {
  id: string;
  name: string;
  category: string;
  subCategory: string;
  currency: string;
  paymentStatus: string;
  plan: string;
  extraImages: boolean;
  automationActive: boolean;
  lastRunAt: string | null;
  user: { email: string };
}
interface Price { category: string; subCategory: string; priceTry: number | null; priceUsd: number | null; costUsd: number | null; shippingUsd: number | null; referenceImage: string | null }
const fetcher = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Veri alınamadı");
  return response.json();
};

function CatalogPriceForm({ prices, refresh }: { prices: Price[]; refresh: () => void }) {
  const physical = ETSY_CATALOG.filter((category) => category.name !== "Digital");
  const [category, setCategory] = useState(physical[0]?.name ?? "");
  const [subCategory, setSubCategory] = useState(physical[0]?.subCategories[0] ?? "");
  const [tryValue, setTryValue] = useState("");
  const [usdValue, setUsdValue] = useState("");
  const [costValue, setCostValue] = useState("");
  const [shippingValue, setShippingValue] = useState("");
  const [referenceFile, setReferenceFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const existing = prices.find((price) => price.category === category && price.subCategory === subCategory);
  const estimate = estimateEtsyCatalogProfit({
    salePriceUsd: usdValue.trim() ? Number(usdValue.replace(",", ".")) : null,
    costUsd: costValue.trim() ? Number(costValue.replace(",", ".")) : null,
    shippingUsd: shippingValue.trim() ? Number(shippingValue.replace(",", ".")) : null,
  });

  useEffect(() => {
    setTryValue(existing?.priceTry?.toString() ?? "");
    setUsdValue(existing?.priceUsd?.toString() ?? "");
    setCostValue(existing?.costUsd?.toString() ?? "");
    setShippingValue(existing?.shippingUsd?.toString() ?? "");
  }, [category, subCategory, existing?.priceTry, existing?.priceUsd, existing?.costUsd, existing?.shippingUsd]);

  async function save() {
    setBusy(true); setMessage("");
    try {
      const priceTry = tryValue.trim() ? Number(tryValue.replace(",", ".")) : null;
      const priceUsd = usdValue.trim() ? Number(usdValue.replace(",", ".")) : null;
      const costUsd = costValue.trim() ? Number(costValue.replace(",", ".")) : null;
      const shippingUsd = shippingValue.trim() ? Number(shippingValue.replace(",", ".")) : null;
      const response = await fetch("/api/admin/etsy/pricing", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, subCategory, priceTry, priceUsd, costUsd, shippingUsd }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Fiyat kaydedilemedi");
      setMessage(priceTry || priceUsd ? "Katalog fiyatı kaydedildi · ürün aktif" : "Fiyat kaldırıldı · ürün pasif"); refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Fiyat kaydedilemedi"); }
    finally { setBusy(false); }
  }

  async function uploadReference() {
    if (!referenceFile) return;
    setBusy(true); setMessage("");
    try {
      const form = new FormData();
      form.set("category", category);
      form.set("subCategory", subCategory);
      form.set("file", referenceFile);
      const response = await fetch("/api/admin/etsy/references", { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Referans yüklenemedi");
      setReferenceFile(null); setMessage("Referans görseli VPS'ye kaydedildi"); refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Referans yüklenemedi"); }
    finally { setBusy(false); }
  }

  return <div className="mb-5 rounded-lg border border-slate-700 p-3 text-sm">
    <h3 className="mb-2 font-semibold">Kategori satış fiyatları</h3>
    <p className="mb-3 text-xs text-slate-400">Mağaza açılmadan da her ürün türünün Etsy satış fiyatını tanımlayabilirsin. TRY ve USD ayrı fiyatlardır. İki fiyat da boşsa ürün pasiftir; boş bırakarak fiyatı kaldırabilirsin.</p>
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Etsy kategorisi" value={category} onChange={(event) => { const next = physical.find((item) => item.name === event.target.value); setCategory(event.target.value); setSubCategory(next?.subCategories[0] ?? ""); setTryValue(""); setUsdValue(""); setReferenceFile(null); }} className="rounded border border-slate-700 bg-slate-950 px-2 py-1">
        {physical.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
      </select>
      <select aria-label="Etsy ürün türü" value={subCategory} onChange={(event) => { setSubCategory(event.target.value); setTryValue(""); setUsdValue(""); setReferenceFile(null); }} className="rounded border border-slate-700 bg-slate-950 px-2 py-1">
        {physical.find((item) => item.name === category)?.subCategories.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
      <label className="text-xs">TRY <input aria-label="TRY katalog fiyatı" value={tryValue} onChange={(event) => setTryValue(event.target.value)} placeholder={existing?.priceTry?.toString() ?? "boş"} inputMode="decimal" className="ml-1 w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1" /></label>
      <label className="text-xs">USD satış <input aria-label="USD katalog fiyatı" value={usdValue} onChange={(event) => setUsdValue(event.target.value)} placeholder={existing?.priceUsd?.toString() ?? "boş"} inputMode="decimal" className="ml-1 w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1" /></label>
      <label className="text-xs">USD tedarikçi <input aria-label="USD tedarikçi maliyeti" value={costValue} onChange={(event) => setCostValue(event.target.value)} placeholder="boş" inputMode="decimal" className="ml-1 w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1" /></label>
      <label className="text-xs">USD ABD kargo <input aria-label="USD ABD kargo tahmini" value={shippingValue} onChange={(event) => setShippingValue(event.target.value)} placeholder="boş" inputMode="decimal" className="ml-1 w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1" /></label>
      <button disabled={busy} onClick={() => void save()} className="rounded bg-orange-600 px-3 py-1 font-semibold disabled:opacity-50">Fiyatı kaydet</button>
    </div>
    <p className="mt-2 text-xs text-slate-400">{estimate ? `Listflow %15 kesinti varsayımıyla tahmini kalan: $${estimate.profitUsd.toFixed(2)}. Gerçek Etsy ücretleri ve kargo değişebilir.` : "USD satış, tedarikçi ve ABD kargosu girilince tahmini kalan gösterilir."}</p>
    {category === "3D" && <div className="mt-3 flex flex-wrap items-center gap-2 rounded border border-slate-700 bg-slate-950/60 p-2">
      {existing?.referenceImage ? (
        // Sunucu medya URL'si dinamik; admin küçük resmi optimize proxy'sinden geçmez.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={existing.referenceImage} alt={`${subCategory} referansı`} className="h-14 w-14 rounded object-cover" />
      ) : <span className="text-xs text-amber-300">Referans görsel eksik · üretim kapalı</span>}
      <input key={`${category}:${subCategory}:${existing?.referenceImage ?? ""}`} type="file" accept="image/jpeg,image/png,image/webp" aria-label="3D ürün referans görseli" onChange={(event) => setReferenceFile(event.target.files?.[0] ?? null)} className="max-w-60 text-xs" />
      <button disabled={busy || !referenceFile} onClick={() => void uploadReference()} className="rounded bg-slate-700 px-2 py-1 text-xs disabled:opacity-50">Referansı yükle</button>
    </div>}
    {message && <p role="status" className="mt-2 text-xs text-amber-300">{message}</p>}
  </div>;
}

function StoreAutomationRow({ store, price, refresh }: { store: Store; price?: Price; refresh: () => void }) {
  const [tryValue, setTryValue] = useState(price?.priceTry?.toString() ?? "");
  const [usdValue, setUsdValue] = useState(price?.priceUsd?.toString() ?? "");
  const [selectedPlan, setSelectedPlan] = useState<EtsyPlanId>(
    ETSY_PLAN_LIST.find((plan) => plan.id === store.plan)?.id ?? "atolye",
  );
  const [extraImages, setExtraImages] = useState(store.extraImages);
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

  async function produceNow() {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/admin/etsy/stores/${store.id}/produce`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Üretim kuyruğa alınamadı");
      setMessage("Üretim admin kuyruğuna alındı");
    } catch (err) { setMessage(err instanceof Error ? err.message : "Üretim kuyruğa alınamadı"); }
    finally { setBusy(false); }
  }

  async function savePlan(paymentStatus: "paid" | "pending") {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/admin/etsy/stores/${store.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentStatus, plan: selectedPlan, extraImages,
          // Kept for older API clients; the server derives this from paymentStatus.
          automationActive: paymentStatus === "paid" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Mağaza güncellenemedi");
      setMessage(paymentStatus === "paid"
        ? store.category === ETSY_CUSTOM_CATEGORY ? "Ödeme onaylandı · mağaza açıldı; fotoğraf kuyruğu hazır" : "Ödeme onaylandı · mağaza açıldı ve cron üretimi başladı"
        : "Ödeme beklemeye alındı · üretim durdu"); refresh();
    } catch (err) { setMessage(err instanceof Error ? err.message : "Hata"); }
    finally { setBusy(false); }
  }

  return <div className="rounded-lg border border-slate-700 p-3 text-sm">
    <div className="mb-2 font-semibold">{store.name} · {store.category} / {store.subCategory}</div>
    <div className="mb-2 text-xs text-slate-400">{store.user.email} · {store.paymentStatus} · {store.plan} · {store.automationActive ? "otomasyon açık" : "otomasyon kapalı"}</div>
    {store.category === ETSY_CUSTOM_CATEGORY ? <p className="mb-2 text-xs text-sky-300">Bu mağaza fotoğraf kuyruğuyla çalışır. Müşteri ürün fotoğrafını Kendi Ürünlerim ekranından yükler; katalog fiyatı ve cron üretimi kullanılmaz.</p> : <>{store.category === "3D" && !price?.referenceImage && <p className="mb-2 text-xs text-amber-300">Bu ürünün referans görseli eksik. Üretim açılamaz.</p>}{!(store.currency === "TRY" ? price?.priceTry : price?.priceUsd) && <p className="mb-2 text-xs text-amber-300">{store.currency} satış fiyatı eksik. Bu ürün pasif; otomasyon açılamaz.</p>}</>}
    <div className="mb-3 flex flex-wrap items-center gap-3">
      <label className="text-xs">Paket
        <select aria-label="Etsy paketi" value={selectedPlan} onChange={(event) => setSelectedPlan(event.target.value as EtsyPlanId)} className="ml-2 rounded border border-slate-700 bg-slate-950 px-2 py-1">
          {ETSY_PLAN_LIST.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · ${plan.priceUsd.toFixed(2)}/ay · {plan.productLimit} ürün</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={extraImages} onChange={(event) => setExtraImages(event.target.checked)} />10 görsel (+${ETSY_EXTRA_IMAGES_USD}/ay)</label>
      <span className="text-xs font-semibold text-orange-300">Toplam ${etsyMonthlyPrice(selectedPlan, extraImages).toFixed(2)}/ay</span>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <label className="text-xs">TRY <input aria-label="TRY satış fiyatı" value={tryValue} onChange={(e) => setTryValue(e.target.value)} inputMode="decimal" className="ml-1 w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1" /></label>
      <label className="text-xs">USD <input aria-label="USD satış fiyatı" value={usdValue} onChange={(e) => setUsdValue(e.target.value)} inputMode="decimal" className="ml-1 w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1" /></label>
      {store.category !== ETSY_CUSTOM_CATEGORY && <button disabled={busy} onClick={() => void savePrice()} className="rounded bg-slate-700 px-2 py-1 disabled:opacity-50">Fiyatı kaydet</button>}
      <button disabled={busy} onClick={() => void savePlan(store.paymentStatus === "paid" ? "paid" : "pending")} className="rounded bg-slate-700 px-2 py-1 disabled:opacity-50">Paket ayarlarını kaydet</button>
      <button disabled={busy} onClick={() => void savePlan(store.paymentStatus === "paid" ? "pending" : "paid")} className="rounded bg-pink-700 px-2 py-1 disabled:opacity-50">
        {store.paymentStatus === "paid" ? "Ödemeyi beklemeye al" : "Ödeme onayla ve mağazayı aç"}
      </button>
      {store.paymentStatus === "paid" && store.category !== ETSY_CUSTOM_CATEGORY && <button disabled={busy} onClick={() => void produceNow()} className="rounded bg-orange-600 px-2 py-1 font-semibold disabled:opacity-50">Şimdi üret</button>}
    </div>
    {message && <p role="status" className="mt-2 text-xs text-amber-300">{message}</p>}
  </div>;
}

export function AutomationSection() {
  const { data: storeData, mutate: refreshStores, error } = useSWR<{ stores: Store[] }>("/api/admin/etsy/stores", fetcher);
  const { data: priceData, mutate: refreshPrices } = useSWR<{ prices: Price[] }>("/api/admin/etsy/pricing", fetcher);
  const prices = priceData?.prices ?? [];
  const threeDProducts = ETSY_CATALOG.find((category) => category.name === "3D")?.subCategories ?? [];
  const ready3D = prices.filter((price) => price.category === "3D" && price.referenceImage && (price.priceTry || price.priceUsd) && threeDProducts.includes(price.subCategory)).length;
  return <section className="mb-8 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
    <h2 className="mb-1 text-lg font-bold">Ürün üretimi ve paketler</h2>
    <p className="mb-4 text-sm text-slate-400">Paket mağaza başınadır ve 30 gün sürer. Önce kategori satış fiyatını gir; ödemeyi doğruladıktan sonra paketi ve isteğe bağlı 10 görseli etkinleştir.</p>
    <div className="mb-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {ETSY_PLAN_LIST.map((plan) => <div key={plan.id} className="rounded-lg border border-orange-400/20 bg-orange-400/5 p-3 text-sm"><strong>{plan.name}</strong><p className="text-orange-300">${plan.priceUsd.toFixed(2)}/ay</p><p className="text-xs text-slate-400">{plan.productLimit} ürün · {plan.intervalHours} saatte bir · 5 görsel</p></div>)}
    </div>
    <CatalogPriceForm prices={prices} refresh={() => void refreshPrices()} />
    <p className="mb-4 text-xs text-slate-400">3D aktif ürünler: {ready3D} / {threeDProducts.length}. Aktif olması için referans görsel ve en az bir satış fiyatı gerekir.</p>
    {error && <p className="text-red-400">Mağazalar alınamadı.</p>}
    <div className="space-y-3">
      {(storeData && priceData ? storeData.stores : []).map((store) => <StoreAutomationRow key={store.id} store={store}
        price={prices.find((p) => p.category === store.category && p.subCategory === store.subCategory)}
        refresh={() => { void refreshStores(); void refreshPrices(); }} />)}
      {storeData?.stores.length === 0 && <p className="text-sm text-slate-500">Henüz Etsy mağazası yok.</p>}
    </div>
  </section>;
}
