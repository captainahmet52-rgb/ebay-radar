"use client";

import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check, Copy, KeyRound, Package, Plus, Shuffle, Store as StoreIcon, Trash2 } from "lucide-react";
import { EtsyReady, useEtsyData, PageHeader } from "@/components/etsy/shared";
import { ETSY_CATALOG, ETSY_CURRENCIES, ETSY_CUSTOM_CATEGORY, ETSY_MIXED_SUBCATEGORY, isValidCatalogPair } from "@/lib/etsy-catalog";
import type { EtsyStore } from "@/types/etsyflow";
import { ExtensionKeyCard } from "@/components/etsy/extension-key-card";
import { EtsyImagePromptEditor } from "@/components/etsy/image-prompt-editor";
import { ETSY_PLAN_LIST, ETSY_EXTRA_IMAGES_USD, etsyPlan } from "@/lib/etsy/plans";
import { EtsyProductPicker, type EtsyProductSelection } from "@/components/etsy/product-picker";
import { storeSelectionLabel } from "@/lib/etsy/store-selection";

const inputClass = "w-full rounded-xl border border-white/10 bg-slate-950 px-3.5 py-3 text-sm text-stone-100 outline-none transition placeholder:text-stone-600 focus:border-orange-300/60 focus:ring-2 focus:ring-orange-300/10";

export default function EtsyStoresPage() {
  const { reload } = useEtsyData();
  const searchParams = useSearchParams();
  const initialCategory = searchParams.get("kategori") ?? "";
  const initialSubCategory = searchParams.get("altKategori") ?? "";
  const hasRadarSelection = isValidCatalogPair(initialCategory, initialSubCategory);
  const [showForm, setShowForm] = useState(hasRadarSelection);
  const [name, setName] = useState("");
  const [category, setCategory] = useState(hasRadarSelection ? initialCategory : "");
  const [subCategory, setSubCategory] = useState(hasRadarSelection ? initialSubCategory : "");
  const [productTypes, setProductTypes] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [currency, setCurrency] = useState<(typeof ETSY_CURRENCIES)[number]>("TRY");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  async function handleSave() {
    if (!name.trim()) return setMessage({ type: "error", text: "Mağaza adı boş olamaz." });
    if (!category || !subCategory) return setMessage({ type: "error", text: "Ürün seçmelisin." });
    setSaving(true);
    try {
      const res = await fetch("/api/etsy/stores", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name.trim(), category, sub_category: subCategory, product_types: productTypes, currency }) });
      if (!res.ok) { const data = await res.json().catch(() => ({})); throw new Error(data.error ?? "Mağaza eklenemedi"); }
      const createdName = name.trim();
      setName(""); setCategory(""); setSubCategory(""); setProductTypes([]); setCurrency("TRY"); setShowForm(false);
      setMessage({ type: "success", text: `“${createdName}” eklendi. Paket aktivasyonundan sonra üretim başlayacak.` });
      reload();
    } catch (error) { setMessage({ type: "error", text: error instanceof Error ? error.message : "Mağaza eklenemedi" }); }
    finally { setSaving(false); setTimeout(() => setMessage(null), 5000); }
  }

  return (
    <EtsyReady>
      {(data) => (
        <div className="space-y-7">
          <PageHeader title="Mağazalarım" subtitle="Mağazanı bağla, görsel stilini tanımla ve ürün üretimini tek yerden yönet." />

          <div className="grid gap-3 md:grid-cols-3" aria-label="Kurulum adımları">
            {[{ n: "01", title: "Mağazanı ekle", text: "Kategori ve para birimini seç" }, { n: "02", title: "Paketi etkinleştir", text: "Kullanım hakkını aç" }, { n: "03", title: "Eklentiyi bağla", text: "Ürünleri Etsy'ye gönder" }].map((step) => (
              <div key={step.n} className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-slate-900 px-4 py-3.5"><span className="text-xs font-black tracking-widest text-orange-300">{step.n}</span><span><span className="block text-sm font-semibold text-stone-200">{step.title}</span><span className="mt-0.5 block text-xs text-stone-500">{step.text}</span></span></div>
            ))}
          </div>

          <section aria-label="Etsy paketleri" className="rounded-2xl border border-white/[0.08] bg-slate-900 p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-2"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-orange-300">Üretim paketleri</p><h2 className="mt-1 text-xl font-bold text-white">İhtiyacına göre seç</h2></div><p className="text-xs text-stone-500">Mağaza başına · 30 gün · USD</p></div>
            <div className="grid gap-3 md:grid-cols-3">{ETSY_PLAN_LIST.map((plan) => <div key={plan.id} className="rounded-xl border border-white/[0.08] bg-slate-900 p-4"><div className="flex items-baseline justify-between gap-2"><h3 className="font-bold text-stone-100">{plan.name}</h3><span className="text-xl font-black text-orange-300">${plan.priceUsd.toFixed(2)}</span></div><p className="mt-2 text-sm text-stone-300">{plan.productLimit} ürün / dönem</p><p className="mt-1 text-xs leading-5 text-stone-500">{plan.intervalHours} saatte bir üretim · ürün başına 5 görsel</p></div>)}</div>
            <p className="mt-4 text-xs leading-5 text-stone-500">10 görsel seçeneği: +${ETSY_EXTRA_IMAGES_USD.toFixed(2)}/ay. Otomatik ve fotoğraftan üretim aynı ürün hakkından düşer. Paket ödemesi canlı destek üzerinden doğrulanıp yönetici tarafından açılır.</p>
          </section>

          {message && <div role="status" className={`rounded-xl border px-4 py-3 text-sm font-medium ${message.type === "success" ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300" : "border-red-400/25 bg-red-400/10 text-red-300"}`}>{message.text}</div>}

          <div className="flex items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-stone-500">Çalışma alanın</p><h2 className="mt-1 text-xl font-bold text-white">Bağlı mağazalar</h2></div><button className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-bold text-[#101419] transition hover:bg-orange-400" onClick={() => setShowForm((value) => !value)}>{showForm ? "Kapat" : <><Plus className="h-4 w-4" /> Mağaza ekle</>}</button></div>

          {showForm && <section className="rounded-2xl border border-orange-300/20 bg-slate-900 p-5 sm:p-6"><div className="mb-5 flex items-start gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-400/10 text-orange-300"><StoreIcon className="h-5 w-5" /></span><div><h3 className="font-bold text-white">Yeni mağaza ekle</h3><p className="mt-1 text-xs text-stone-500">Mağaza ödeme onayından sonra açılır. Kendi Ürünlerim seçersen fotoğrafları sen yüklersin; paket aralığına göre sırayla üretilir.</p></div></div><div className="grid gap-4 md:grid-cols-2"><label className="block"><span className="mb-2 block text-xs font-semibold text-stone-300">Mağaza ismi <b className="text-orange-300">*</b></span><input className={inputClass} placeholder="Örn. Gfgsfg Studio" value={name} onChange={(event) => setName(event.target.value)} /></label><div><span className="mb-2 block text-xs font-semibold text-stone-300">Ürün seçimi <b className="text-orange-300">*</b></span><button type="button" onClick={() => setPicking(true)} className={`${inputClass} flex items-center justify-between gap-3 text-left`}><span className="min-w-0 truncate">{category ? `${category} · ${storeSelectionLabel(subCategory, productTypes)}` : "Kategori ve ürün seç"}</span><Shuffle className="h-4 w-4 shrink-0 text-orange-300" /></button></div><label className="block"><span className="mb-2 block text-xs font-semibold text-stone-300">Para birimi</span><select className={`${inputClass} cursor-pointer`} value={currency} onChange={(event) => setCurrency(event.target.value as (typeof ETSY_CURRENCIES)[number])}>{ETSY_CURRENCIES.map((item) => <option key={item} value={item}>{item === "TRY" ? "TRY (₺)" : "USD ($)"}</option>)}</select></label></div><button className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-bold text-[#101419] transition hover:bg-orange-400 disabled:opacity-40" onClick={handleSave} disabled={saving}>{saving ? "Kaydediliyor..." : "Mağazayı kaydet"}</button><EtsyProductPicker open={picking} onClose={() => setPicking(false)} storeName={name.trim() || "Yeni mağaza"} currency={currency} initial={{ category: category || ETSY_CATALOG[0].name, subCategory, productTypes }} confirmLabel="Seç" onSave={async (next) => { setCategory(next.category); setSubCategory(next.subCategory); setProductTypes(next.productTypes); }} /></section>}

          {data.stores.length === 0 ? <div className="rounded-2xl border border-dashed border-orange-300/25 bg-orange-400/[0.04] px-6 py-14 text-center"><StoreIcon className="mx-auto h-9 w-9 text-orange-300" /><h2 className="mt-4 text-lg font-bold text-white">İlk mağazanı ekle</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-stone-400">Kategori ve para birimini seç. Paket onaylandıktan sonra ilk ürün üretimini başlatabilirsin.</p><button onClick={() => setShowForm(true)} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl border border-orange-300/30 px-4 text-sm font-semibold text-orange-200 hover:bg-orange-400/10">Mağaza formunu aç</button></div> : <div className="space-y-4">{data.stores.map((store) => <StoreCard key={store.id} store={store} productCount={data.products.filter((product) => product.store_id === store.id).length} onChanged={reload} />)}</div>}
          {data.stores.length > 0 && <ExtensionKeyCard />}
        </div>
      )}
    </EtsyReady>
  );
}

const statusColors: Record<string, string> = { active: "border-emerald-300/30 bg-emerald-300/10 text-emerald-300", inactive: "border-stone-500/30 bg-stone-500/10 text-stone-400", paused: "border-amber-300/30 bg-amber-300/10 text-amber-300" };

function StoreCard({ store, productCount, onChanged }: { store: EtsyStore; productCount: number; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [picking, setPicking] = useState(false);
  async function remove() {
    if (!window.confirm(`“${store.name}” mağazasını silmek istediğine emin misin?`)) return;
    setBusy(true);
    try { const response = await fetch(`/api/etsy/stores/${store.id}`, { method: "DELETE" }); if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.error ?? "Silinemedi"); } onChanged(); }
    catch (error) { window.alert(error instanceof Error ? error.message : "Silinemedi"); setBusy(false); }
  }
  async function saveSelection(next: EtsyProductSelection) {
    const response = await fetch(`/api/etsy/stores/${store.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ category: next.category, sub_category: next.subCategory, product_types: next.productTypes }) });
    if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.error ?? "Ürün değiştirilemedi"); }
    onChanged();
  }
  function copyClientId() { if (!store.client_id) return; void navigator.clipboard.writeText(store.client_id); setCopied(true); setTimeout(() => setCopied(false), 2000); }

  return (
    <article className="overflow-hidden rounded-2xl border border-white/[0.1] bg-slate-900 shadow-[0_16px_40px_rgba(0,0,0,0.2)]">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.08] px-4 py-4 sm:px-6 sm:py-5"><div className="flex min-w-0 items-start gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-orange-300/20 bg-orange-400/10 text-orange-300"><StoreIcon className="h-5 w-5" /></span><div className="min-w-0"><h3 className="truncate text-lg font-bold text-white">{store.name}</h3><p className="mt-1 text-xs text-stone-500">{store.category ?? "Kategori yok"} · {storeSelectionLabel(store.sub_category, store.product_types)} · {store.currency}</p></div></div><div className="flex items-center gap-2"><span className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${statusColors[store.status] ?? statusColors.inactive}`}>{store.status === "active" ? "Aktif" : store.status === "paused" ? "Durduruldu" : "Pasif"}</span>{store.category !== "Digital" && <button type="button" onClick={() => setPicking(true)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-orange-300/30 px-3 text-xs font-semibold text-orange-200 transition hover:bg-orange-400/10"><Shuffle className="h-4 w-4" /> Ürünü değiştir</button>}<button onClick={remove} disabled={busy} aria-label="Mağazayı sil" className="flex h-10 w-10 items-center justify-center rounded-xl border border-red-300/20 text-red-300 transition hover:bg-red-300/10 disabled:opacity-40"><Trash2 className="h-4 w-4" /></button></div></header>
      <div className="grid gap-4 p-4 sm:p-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.65fr)]">
        <div className="min-w-0 space-y-4"><div className="flex flex-wrap gap-2 text-xs"><span className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-stone-300">Paket: <b className="text-stone-100">{store.payment_status === "paid" ? etsyPlan(store.plan ?? "")?.name ?? "Aktif" : "Aktivasyon bekliyor"}</b></span><span className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-stone-300">{store.extra_images ? "10" : "5"} görsel / ürün</span>{store.plan_expires_at && <span className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-stone-400">Bitiş: {new Date(store.plan_expires_at).toLocaleDateString("tr-TR")}</span>}</div>{store.payment_status === "paid" && store.quota && <div className="rounded-xl border border-orange-300/15 bg-orange-400/[0.05] px-3.5 py-3"><div className="flex items-center justify-between gap-3 text-xs"><span className="text-stone-300">Bu dönem kullanılan ürün hakkı</span><b className="text-orange-200">{store.quota.used}/{store.quota.limit}</b></div><div className="mt-2 h-1.5 overflow-hidden rounded-lg bg-white/10"><div className="h-full rounded-lg bg-orange-400" style={{ width: `${Math.min(100, (store.quota.used / Math.max(1, store.quota.limit)) * 100)}%` }} /></div><p className="mt-2 text-[11px] text-stone-500">{store.quota.remaining} ürün hakkın kaldı</p></div>}{store.category === ETSY_CUSTOM_CATEGORY ? <div className="rounded-xl border border-orange-300/20 bg-orange-400/[0.05] p-4 text-sm text-stone-300"><p className="font-semibold text-orange-200">Kendi ürünlerini fotoğraftan üret</p><p className="mt-1 text-xs leading-5 text-stone-400">Fotoğrafını ve kısa açıklamanı yükle; ürünün paket aralığına göre sıraya alınır.</p><Link href="/etsy/fotograftan-urun" className="mt-3 inline-flex min-h-10 items-center rounded-lg bg-orange-500 px-3 py-2 text-xs font-bold text-[#101419] hover:bg-orange-400">Fotoğraftan üretime git</Link></div> : store.sub_category === ETSY_MIXED_SUBCATEGORY ? <p className="rounded-xl border border-orange-300/20 bg-orange-400/[0.05] p-4 text-xs leading-5 text-stone-300">Karışık üretimde görsel tarifleri her ürüne göre otomatik hazırlanır.</p> : store.category !== "Digital" && <EtsyImagePromptEditor store={store} />}</div>
        <aside className="flex min-w-0 flex-col gap-4"><div className="rounded-2xl border border-white/[0.08] bg-slate-900 p-4"><div className="flex items-start gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-400/10 text-orange-300"><KeyRound className="h-4 w-4" /></span><div><h4 className="text-sm font-bold text-white">Chrome eklentisi bağlantısı</h4><p className="mt-1 text-xs leading-5 text-stone-500">Ürünleri bu mağazaya göndermek için eklentiye aşağıdaki kodu gir.</p></div></div>{store.client_id ? <div className="mt-4 rounded-xl border border-white/10 bg-slate-950 p-3"><div className="flex items-center justify-between gap-3"><code className="min-w-0 break-all text-xs font-bold tracking-wide text-orange-300">{store.client_id}</code><button onClick={copyClientId} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/10 px-2.5 text-xs font-semibold text-stone-300 hover:border-orange-300/40 hover:text-white">{copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}{copied ? "Kopyalandı" : "Kopyala"}</button></div></div> : <p className="mt-4 rounded-xl border border-white/10 bg-slate-950 px-3 py-3 text-xs text-stone-500">Client ID atanıyor...</p>}</div><div className="rounded-2xl border border-white/[0.08] bg-slate-900 p-4"><div className="flex items-center gap-2 text-sm font-bold text-white"><Package className="h-4 w-4 text-orange-300" /> Üretim durumu</div><p className="mt-2 text-xs leading-5 text-stone-500">{productCount} ürün üretildi. {store.interval_hours ? `Otomatik üretim ${store.interval_hours} saatte bir kontrol edilir.` : "Otomatik üretim aralığı hazırlanıyor."}</p>{store.next_run_at && store.payment_status === "paid" && <p className="mt-2 text-xs font-semibold text-orange-200">Sıradaki üretim kontrolü: {new Date(store.next_run_at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</p>}<div className="mt-4"><div className="w-full rounded-xl border border-emerald-300/20 bg-emerald-300/[0.06] px-3 py-2.5 text-xs leading-5 text-emerald-200">Mağaza açık. Cron, paket aralığına göre otomatik üretim yapıyor; üretim komutu admin panelinden yönetilir.</div></div></div></aside>
      </div>
      <EtsyProductPicker open={picking} onClose={() => setPicking(false)} storeName={store.name} currency={store.currency} initial={{ category: store.category ?? "", subCategory: store.sub_category ?? "", productTypes: store.product_types ?? [] }} note="Yeni üretimler seçtiğin üründen gelir. Sırada bekleyen ürünler değişmez. Görsel tarifleri yeni ürüne göre yenilenir." onSave={saveSelection} />
    </article>
  );
}
