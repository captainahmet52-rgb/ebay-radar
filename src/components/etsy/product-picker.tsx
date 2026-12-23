"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Search } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import { ETSY_CATALOG, ETSY_CUSTOM_CATEGORY, ETSY_CUSTOM_SUBCATEGORY, ETSY_MIXED_SUBCATEGORY, findCatalogCategory } from "@/lib/etsy-catalog";
import { hasEtsyCatalogPrice } from "@/lib/etsy/catalog-availability";
import type { CatalogPricingResponse } from "@/app/api/etsy/catalog-pricing/route";

export interface EtsyProductSelection { category: string; subCategory: string; productTypes: string[] }

interface Props {
  open: boolean;
  onClose: () => void;
  storeName: string;
  currency: string;
  initial: EtsyProductSelection;
  confirmLabel?: string;
  note?: string;
  /** Hata atarsa mesaj pencerede gösterilir, pencere açık kalır. */
  onSave: (selection: EtsyProductSelection) => Promise<void>;
}

type Mode = "single" | "several" | "all";

const MODES: { id: Mode; title: string; text: string }[] = [
  { id: "single", title: "Tek ürün", text: "Her ilan seçtiğin tek üründen üretilir." },
  { id: "several", title: "Seçtiklerim karışık", text: "Aşağıdan birkaç ürün seç; her ilan onlardan rastgele biri olur." },
  { id: "all", title: "Hepsi karışık", text: "Bu kategorideki bütün hazır ürünlerden rastgele üretilir; yeni eklenen ürünler de girer." },
];

const CATEGORIES = [
  ...ETSY_CATALOG.filter((item) => item.name !== "Digital").map((item) => ({ name: item.name as string, icon: item.icon as string })),
  { name: ETSY_CUSTOM_CATEGORY, icon: "📷" },
];

const lower = (text: string) => text.toLocaleLowerCase("tr-TR");

export function EtsyProductPicker(props: Props) {
  // İçerik yalnız pencere açıkken bağlanır; her açılışta kayıtlı seçimden başlar.
  return (
    <Modal open={props.open} onClose={props.onClose} title="Ürün seçimi" className="max-w-5xl">
      <PickerBody {...props} />
    </Modal>
  );
}

function PickerBody({ onClose, storeName, currency, initial, confirmLabel = "Kaydet", note, onSave }: Props) {
  const initialMixed = initial.subCategory === ETSY_MIXED_SUBCATEGORY;
  const [category, setCategory] = useState(initial.category);
  const [mode, setMode] = useState<Mode>(!initialMixed ? "single" : initial.productTypes.length ? "several" : "all");
  const [picked, setPicked] = useState<string[]>(initialMixed ? initial.productTypes : [initial.subCategory]);
  const [query, setQuery] = useState("");
  const [prices, setPrices] = useState<CatalogPricingResponse["prices"] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoadFailed(false);
    const response = await fetch("/api/etsy/catalog-pricing").catch(() => null);
    const body = response?.ok ? ((await response.json().catch(() => null)) as CatalogPricingResponse | null) : null;
    if (body) setPrices(body.prices);
    else setLoadFailed(true);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const custom = category === ETSY_CUSTOM_CATEGORY;
  const types: readonly string[] = findCatalogCategory(category)?.subCategories ?? [];
  // Yalnız üretime hazır ürünler: fiyatı ve referans görseli olanlar.
  const ready = types.filter((name) => {
    const entry = prices?.[`${category}:${name}`];
    return Boolean(entry?.referenceImage) && hasEtsyCatalogPrice({ priceTry: entry?.priceTry ?? null, priceUsd: entry?.priceUsd ?? null }, currency);
  });
  const visible = ready.filter((name) => lower(name).includes(lower(query.trim())));
  const chosen = picked.filter((name) => ready.includes(name));
  const canSave = !saving && (custom || (prices !== null && (mode === "single" ? chosen.length === 1 : mode === "several" ? chosen.length >= 2 : ready.length > 0)));

  function changeCategory(name: string) {
    if (name === category) return;
    setCategory(name);
    setPicked([]);
    setQuery("");
  }

  function changeMode(next: Mode) {
    setMode(next);
    if (next === "single") setPicked(chosen.slice(0, 1));
  }

  function pick(name: string) {
    if (mode === "single") return setPicked([name]);
    setPicked((current) => current.includes(name) ? current.filter((item) => item !== name) : [...current, name]);
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      await onSave(custom ? { category, subCategory: ETSY_CUSTOM_SUBCATEGORY, productTypes: [] }
        : mode === "single" ? { category, subCategory: chosen[0], productTypes: [] }
        : { category, subCategory: ETSY_MIXED_SUBCATEGORY, productTypes: mode === "several" ? chosen : [] });
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Seçim kaydedilemedi");
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-stone-400">{storeName}</p>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Kategori">
        {CATEGORIES.map((item) => (
          <button key={item.name} type="button" aria-pressed={category === item.name} onClick={() => changeCategory(item.name)}
            className={cn("min-h-10 rounded-xl border px-3 text-xs font-semibold transition", category === item.name ? "border-orange-300/60 bg-orange-400/20 text-orange-200" : "border-white/10 text-stone-300 hover:border-orange-300/30")}>
            {item.icon} {item.name}
          </button>
        ))}
      </div>

      {custom ? (
        <p className="rounded-xl border border-orange-300/20 bg-orange-400/[0.05] p-5 text-sm leading-6 text-stone-300">Ürün fotoğraflarını sen yüklersin; paket aralığına göre sırayla üretilir.</p>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-3" role="group" aria-label="Üretim şekli">
            {MODES.map((item) => (
              <button key={item.id} type="button" aria-pressed={mode === item.id} onClick={() => changeMode(item.id)}
                className={cn("rounded-2xl border p-4 text-left transition", mode === item.id ? "border-orange-300/60 bg-orange-400/10" : "border-white/10 hover:border-orange-300/30")}>
                <span className="block text-sm font-bold text-white">{item.title}</span>
                <span className="mt-1 block text-xs leading-5 text-stone-400">{item.text}</span>
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Ürün ara" placeholder={`${ready.length} ürün içinde ara...`}
              className="w-full rounded-xl border border-white/10 bg-slate-950 py-3 pl-10 pr-3.5 text-sm text-stone-100 outline-none placeholder:text-stone-500 focus:border-orange-300/60" />
          </div>

          {loadFailed ? (
            <p role="alert" className="py-10 text-center text-sm text-red-300">Ürünler yüklenemedi. <button type="button" onClick={() => void load()} className="min-h-10 font-semibold underline">Tekrar dene</button></p>
          ) : prices === null ? (
            <p className="py-10 text-center text-sm text-stone-400">Ürünler yükleniyor...</p>
          ) : visible.length === 0 ? (
            <p className="py-10 text-center text-sm text-stone-400">{ready.length ? "Aramana uyan ürün yok." : "Bu kategoride şu an hazır ürün yok."}</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {visible.map((name) => {
                const active = mode === "all" || chosen.includes(name);
                return (
                  <button key={name} type="button" aria-pressed={active} disabled={mode === "all"} onClick={() => pick(name)}
                    className={cn("relative overflow-hidden rounded-2xl border text-left transition", active ? "border-emerald-400 bg-emerald-400/10" : "border-white/10 hover:border-orange-300/40")}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={prices[`${category}:${name}`]?.referenceImage} alt="" loading="lazy" decoding="async" className="aspect-square w-full bg-slate-950 object-cover" />
                    <span className="block px-3 py-2.5 text-xs font-semibold text-stone-100">{name}</span>
                    {active && <span className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500" style={{ color: "#fff" }}><Check className="h-4 w-4" /></span>}
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      <div className="sticky -bottom-4 rounded-b-2xl -mx-4 -mb-4 border-t border-white/10 bg-slate-900 px-4 py-3 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6">
        {note && <p className="mb-2 text-xs leading-5 text-stone-400">{note}</p>}
        {error && <p role="alert" className="mb-2 text-sm text-red-300">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm font-semibold text-stone-200">{custom ? "Kendi fotoğrafların" : mode === "all" ? `Bütün ürünler: ${ready.length}` : `${chosen.length} ürün seçildi`}</span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-white/10 px-4 text-sm font-semibold text-stone-300">Vazgeç</button>
            <button type="button" onClick={() => void save()} disabled={!canSave} className="min-h-11 rounded-xl bg-orange-500 px-5 text-sm font-bold text-[#101419] transition hover:bg-orange-400 disabled:opacity-40">{saving ? "Kaydediliyor..." : confirmLabel}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
