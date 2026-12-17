"use client";

import { useState } from "react";
import { Trash2, Copy, Check, Loader2, Store, ArrowRight, Plus } from "lucide-react";
import { EtsyReady, useEtsyData, PageHeader } from "@/components/etsy/shared";
import { ETSY_CATALOG, ETSY_CURRENCIES, findCatalogCategory } from "@/lib/etsy-catalog";
import type { EtsyStore } from "@/types/etsyflow";
import { ExtensionKeyCard } from "@/components/etsy/extension-key-card";
import { EtsyImagePromptEditor } from "@/components/etsy/image-prompt-editor";
import { ETSY_PLAN_LIST, ETSY_EXTRA_IMAGES_USD, etsyPlan } from "@/lib/etsy/plans";

/** EtsyFlow'un kendi Stores.jsx'i (KODLAR/etsyflow-project) baz alındı — ödeme/Pinterest/özel ürün modalları hariç. */
export default function EtsyStoresPage() {
  const { reload } = useEtsyData();
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [subCategory, setSubCategory] = useState("");
  const [currency, setCurrency] = useState<(typeof ETSY_CURRENCIES)[number]>("TRY");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const subCategories = findCatalogCategory(category)?.subCategories ?? [];
  const inputCls =
    "w-full px-3.5 py-2.5 bg-[#0c0a09] border border-[#292524] rounded-lg text-[#d6d3d1] text-sm outline-none focus:border-[#f1641e]/50 transition";

  async function handleSave() {
    if (!name.trim()) return setMessage({ type: "error", text: "Mağaza adı boş olamaz." });
    if (!category) return setMessage({ type: "error", text: "Kategori seçmelisiniz." });
    if (!subCategory) return setMessage({ type: "error", text: "Alt kategori seçmelisiniz." });

    setSaving(true);
    try {
      const res = await fetch("/api/etsy/stores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), category, sub_category: subCategory, currency }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? "Eklenemedi");
      }
      setName("");
      setCategory("");
      setSubCategory("");
      setCurrency("TRY");
      setShowForm(false);
      setMessage({ type: "success", text: `"${name.trim()}" eklendi. Paket yöneticide aktifleştirildikten sonra üretim başlayacak.` });
      reload();
    } catch (e) {
      setMessage({ type: "error", text: e instanceof Error ? e.message : "Eklenemedi" });
    } finally {
      setSaving(false);
      setTimeout(() => setMessage(null), 5000);
    }
  }

  return (
    <EtsyReady>
      {(data) => (
        <div>
          <PageHeader title="Mağazalarım" subtitle="Mağazanı ekle, paketini etkinleştir ve eklentiyle Etsy'ye ürün yükle." />

          <div className="mb-6 grid gap-3 sm:grid-cols-3">
            {["1 · Mağazanı ekle", "2 · Paket aktivasyonu", "3 · Eklentiyi bağla"].map((step) => (
              <div key={step} className="rounded-xl border border-white/10 bg-[#1b1713] px-4 py-3 text-xs font-medium text-stone-300">{step}</div>
            ))}
          </div>
          <section aria-label="Etsy paketleri" className="mb-7">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2"><h2 className="text-lg font-bold text-white">Mağaza paketleri</h2><p className="text-xs text-stone-400">Mağaza başına · 30 gün · USD</p></div>
            <div className="grid gap-3 md:grid-cols-3">
              {ETSY_PLAN_LIST.map((plan) => <div key={plan.id} className="rounded-xl border border-orange-300/20 bg-[#1b1713] p-4">
                <div className="flex items-baseline justify-between gap-2"><h3 className="font-bold text-white">{plan.name}</h3><span className="text-xl font-black text-orange-300">${plan.priceUsd.toFixed(2)}</span></div>
                <p className="mt-2 text-sm text-stone-300">{plan.productLimit} ürün / dönem</p>
                <p className="mt-1 text-xs text-stone-400">{plan.intervalHours} saatte bir üretim · ürün başına 5 görsel</p>
              </div>)}
            </div>
            <p className="mt-3 text-xs text-stone-400">10 görsel seçeneği: +${ETSY_EXTRA_IMAGES_USD.toFixed(2)}/ay. Otomatik ve fotoğraftan üretim aynı ürün hakkından düşer. Paket ödemesi canlı destek üzerinden doğrulanıp yönetici tarafından açılır.</p>
          </section>

          {message && (
            <div
              className={`mb-4 px-4 py-3 rounded-lg text-sm font-medium ${
                message.type === "success"
                  ? "bg-green-500/10 border border-green-500/30 text-green-400"
                  : "bg-red-500/10 border border-red-500/30 text-red-400"
              }`}
            >
              {message.text}
            </div>
          )}

          <button
            className="mb-5 inline-flex items-center gap-2 rounded-lg bg-orange-500 px-5 py-3 text-sm font-semibold text-stone-950 transition-colors hover:bg-orange-400 focus-visible:outline-2 focus-visible:outline-orange-300"
            onClick={() => setShowForm((v) => !v)}
          >
            {showForm ? "Kapat" : <><Plus className="h-4 w-4" /> Mağaza ekle</>}
          </button>

          {showForm && (
            <div className="mb-5 rounded-2xl border border-white/10 bg-[#1b1713] p-5 sm:p-6">
              <h3 className="text-sm font-bold text-[#f5f5f4] mb-4">Yeni Mağaza Ekle</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#a8a29e] mb-1.5">Mağaza İsmi *</label>
                  <input className={inputCls} placeholder="Mağaza adı" value={name} onChange={(e) => setName(e.target.value)} />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#a8a29e] mb-1.5">Kategori *</label>
                  <select
                    className={inputCls + " cursor-pointer"}
                    value={category}
                    onChange={(e) => {
                      setCategory(e.target.value);
                      setSubCategory("");
                    }}
                  >
                    <option value="">Kategori Seçin</option>
                    {ETSY_CATALOG.filter((c) => c.name !== "Digital").map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.icon} {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#a8a29e] mb-1.5">Alt Kategori *</label>
                  <select
                    className={inputCls + " cursor-pointer disabled:opacity-50"}
                    value={subCategory}
                    onChange={(e) => setSubCategory(e.target.value)}
                    disabled={!category}
                  >
                    <option value="">Alt Kategori Seçin</option>
                    {subCategories.map((sc) => (
                      <option key={sc} value={sc}>
                        {sc}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#a8a29e] mb-1.5">Para Birimi</label>
                  <select
                    className={inputCls + " cursor-pointer"}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as (typeof ETSY_CURRENCIES)[number])}
                  >
                    {ETSY_CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c === "TRY" ? "TRY (₺)" : "USD ($)"}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                className="bg-gradient-to-r from-[#f1641e] to-[#d65212] text-[#0c0a09] px-5 py-3 sm:py-2.5 rounded-xl text-sm font-bold mt-4 hover:opacity-90 transition disabled:opacity-50 w-full sm:w-auto"
                onClick={handleSave}
                disabled={saving}
              >
                {saving ? "Kaydediliyor..." : "Mağazayı Kaydet"}
              </button>
            </div>
          )}

          {data.stores.length === 0 ? (
            <div className="mb-7 rounded-2xl border border-dashed border-orange-400/25 bg-orange-500/5 px-6 py-10 text-center">
              <Store className="mx-auto h-9 w-9 text-orange-400" />
              <h2 className="mt-4 text-lg font-semibold text-white">İlk mağazanı ekle</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-stone-400">Kategori ve para birimini seç. Paket onaylandıktan sonra ürün üretimini başlatabilirsin.</p>
              <button onClick={() => setShowForm(true)} className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-orange-300 hover:text-orange-200">Mağaza formunu aç <ArrowRight className="h-4 w-4" /></button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {data.stores.map((store) => (
                <StoreCard
                  key={store.id}
                  store={store}
                  productCount={data.products.filter((p) => p.store_id === store.id).length}
                  onChanged={reload}
                />
              ))}
            </div>
          )}
          {data.stores.length > 0 && <ExtensionKeyCard />}
        </div>
      )}
    </EtsyReady>
  );
}

const statusColors: Record<string, string> = {
  active: "text-green-400 border-green-400/30",
  inactive: "text-[#a8a29e] border-[#44403c]",
  paused: "text-yellow-400 border-yellow-400/30",
};

function StoreCard({
  store,
  productCount,
  onChanged,
}: {
  store: EtsyStore;
  productCount: number;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [productionMessage, setProductionMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const isActive = store.status === "active";

  async function toggleStatus() {
    setBusy(true);
    try {
      const res = await fetch(`/api/etsy/stores/${store.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: isActive ? "inactive" : "active" }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? "İşlem başarısız");
      }
      onChanged();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "İşlem başarısız");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`"${store.name}" mağazasını silmek istediğine emin misin?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/etsy/stores/${store.id}`, { method: "DELETE" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? "Silinemedi");
      }
      onChanged();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Silinemedi");
      setBusy(false);
    }
  }

  function copyClientId() {
    if (!store.client_id) return;
    navigator.clipboard.writeText(store.client_id);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function produceNow() {
    setBusy(true);
    setProductionMessage("");
    try {
      const response = await fetch(`/api/etsy/stores/${store.id}/produce`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Üretim başlatılamadı");
      setProductionMessage("Ürün üretimi sıraya alındı. Ürünlerim sayfasından sonucu takip et.");
    } catch (err) {
      setProductionMessage(err instanceof Error ? err.message : "Üretim başlatılamadı");
    } finally {
      setBusy(false);
    }
  }

  const icon = findCatalogCategory(store.category ?? "")?.icon ?? "🛍️";

  return (
    <div className="bg-[#1c1917] border border-[#292524] rounded-xl p-4 sm:p-5">
      <div className="flex justify-between items-center gap-2 mb-3">
        <h3 className="text-lg font-bold text-[#f5f5f4] flex items-center gap-2 min-w-0 break-words">
          <span>{icon}</span> {store.name}
        </h3>
        <div className="flex items-center gap-2 flex-shrink-0">
          <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${statusColors[store.status] ?? statusColors.active}`}>
            {store.status === "active" ? "Aktif" : store.status === "paused" ? "Durduruldu" : "Pasif"}
          </span>
          <button
            onClick={remove}
            disabled={busy}
            className="p-2.5 sm:p-1.5 rounded-lg text-xs border text-red-400 border-red-400/30 hover:bg-red-400/10 transition disabled:opacity-50"
            title="Mağazayı Sil"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      <div className="text-xs text-[#78716c] mb-3">
        {store.category ?? "—"}
        {store.sub_category ? ` · ${store.sub_category}` : ""} · {store.currency}
      </div>

      <div className="text-xs text-[#a8a29e] mb-3">
        Paket: {store.payment_status === "paid" ? `${etsyPlan(store.plan ?? "")?.name ?? "Aktif"} · ${store.extra_images ? "10" : "5"} görsel · aktif` : "Aktivasyon bekliyor"}
        {store.plan_expires_at && <span className="ml-2">· Bitiş: {new Date(store.plan_expires_at).toLocaleDateString("tr-TR")}</span>}
      </div>
      {store.payment_status === "paid" && store.quota && <p className="mb-3 text-xs text-orange-200">Bu dönem {store.quota.used}/{store.quota.limit} ürün hakkı kullanıldı · {store.quota.remaining} kaldı</p>}

      {store.category !== "Digital" && <EtsyImagePromptEditor store={store} onSaved={onChanged} />}

      {store.client_id ? (
        <div className="bg-[#0c0a09] border border-[#f1641e]/20 rounded-xl p-3 mb-3">
          <div className="text-[10px] font-semibold text-[#78716c] uppercase tracking-wider mb-1">Client ID</div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-base sm:text-lg font-black font-mono text-[#f1641e] tracking-widest break-all">{store.client_id}</span>
            <button
              onClick={copyClientId}
              className={`px-2.5 py-2 sm:py-1 flex-shrink-0 rounded-lg text-xs font-semibold border transition flex items-center gap-1 ${
                copied ? "text-green-400 border-green-400/30 bg-green-400/10" : "text-[#a8a29e] border-[#44403c] hover:text-[#f1641e] hover:border-[#f1641e]/30"
              }`}
            >
              {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copied ? "Kopyalandı" : "Kopyala"}
            </button>
          </div>
          <div className="text-[10px] text-[#57534e] mt-1.5 text-center">Chrome eklentisine bu ID&apos;yi girin</div>
        </div>
      ) : (
        <div className="bg-[#0c0a09] border border-[#292524] rounded-xl p-3 mb-3 text-xs text-[#78716c] text-center">
          Client ID atanıyor...
        </div>
      )}

      <div className="flex items-center justify-between pt-3 border-t border-[#292524]">
        <div className="text-xs text-[#78716c]">
          Üretilen ürün: <span className="font-bold text-[#d6d3d1]">{productCount}</span>
        </div>
        <button
          onClick={toggleStatus}
          disabled={busy}
          className="text-xs font-semibold px-3 py-2.5 sm:py-1.5 rounded-lg border border-[#292524] text-[#a8a29e] hover:text-[#d6d3d1] hover:border-[#44403c] transition disabled:opacity-50"
        >
          {isActive ? "Durdur" : "Başlat"}
        </button>
      </div>
      {store.payment_status === "paid" && (
        <button onClick={() => void produceNow()} disabled={busy || !isActive || !store.automation_active}
          className="mt-3 w-full rounded-lg bg-[#f1641e] px-3 py-2 text-xs font-bold text-[#0c0a09] disabled:opacity-50">
          Şimdi bir ürün üret
        </button>
      )}
      {productionMessage && <p className="mt-2 text-xs text-[#d6d3d1]">{productionMessage}</p>}
    </div>
  );
}
