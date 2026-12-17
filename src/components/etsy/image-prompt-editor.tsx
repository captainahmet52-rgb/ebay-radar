"use client";

import { useState } from "react";
import { Check, ChevronDown, ImagePlus, Info, Sparkles, WandSparkles } from "lucide-react";
import { resolveEtsyImagePrompts, suggestEtsyImagePrompts } from "@/lib/etsy/image-prompts";
import type { EtsyStore } from "@/types/etsyflow";

export function EtsyImagePromptEditor({ store }: { store: EtsyStore }) {
  const [open, setOpen] = useState(true);
  const [showTen, setShowTen] = useState(Boolean(store.extra_images || store.image_prompts?.length === 10));
  const [prompts, setPrompts] = useState<string[]>(() =>
    resolveEtsyImagePrompts(store.category ?? "", store.sub_category ?? "", store.image_prompts ?? [], 10),
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [savedCount, setSavedCount] = useState(store.image_prompts?.length ?? 0);
  const count: 5 | 10 = showTen || store.extra_images ? 10 : 5;
  const ready = prompts.slice(0, count).every((prompt) => prompt.trim().length >= 12);

  function suggest() {
    const suggestions = suggestEtsyImagePrompts(store.category ?? "", store.sub_category ?? "", count);
    setPrompts((current) => current.map((prompt, index) => index < count ? suggestions[index] : prompt));
    setMessage("Lean önerileri dolduruldu. İstersen değiştirip kaydedebilirsin.");
  }

  async function save() {
    if (!ready) {
      setMessage("Her görsel için en az 12 karakterlik bir prompt yaz veya Lean önerilerini kullan.");
      return;
    }
    setBusy(true);
    setMessage("");
    // Close immediately on a deliberate save. If the request fails, reopen the
    // editor so the user can correct the prompts without losing context.
    setOpen(false);
    try {
      const response = await fetch(`/api/etsy/stores/${store.id}/image-prompts`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompts: prompts.slice(0, count).map((prompt) => prompt.trim()) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error === "validation" ? result.issues?.[0]?.message : result.error);
      setSavedCount(count);
      setMessage(`${count} görsel promptu kaydedildi.`);
    } catch (error) {
      setOpen(true);
      setMessage(error instanceof Error ? error.message : "Promptlar kaydedilemedi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-orange-300/20 bg-[#11161c] shadow-[0_16px_36px_rgba(0,0,0,0.18)]" aria-labelledby={`prompt-title-${store.id}`}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex min-h-[72px] w-full items-center justify-between gap-4 border-b border-white/[0.07] bg-gradient-to-r from-orange-400/[0.12] to-transparent px-4 py-4 text-left transition hover:from-orange-400/[0.17] sm:px-5"
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-orange-300/25 bg-orange-400/10 text-orange-300"><ImagePlus className="h-5 w-5" /></span>
          <span className="min-w-0">
            <span id={`prompt-title-${store.id}`} className="block text-sm font-bold text-white sm:text-[15px]">Ürün görsellerini tanımla</span>
            <span className="mt-1 block text-xs text-stone-400">{savedCount ? `${Math.min(savedCount, count)}/${count} prompt kayıtlı` : "Lean önerileri hazır · şimdi seç veya kendin yaz"}</span>
          </span>
        </span>
        <ChevronDown className={`h-5 w-5 shrink-0 text-stone-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="space-y-5 p-4 sm:p-5">
          <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-start">
            <div className="flex gap-3 rounded-xl border border-sky-300/15 bg-sky-300/[0.05] p-3.5"><Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" /><p className="text-xs leading-5 text-stone-300">Her prompt farklı bir açı, ışık ve kullanım sahnesi üretir. Ürünün şeklini değiştirmez; 3D ürünlerde onaylı referans görsel korunur.</p></div>
            <button type="button" onClick={suggest} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-orange-300/45 bg-orange-400/10 px-4 py-2.5 text-xs font-bold text-orange-200 transition hover:bg-orange-400/20 focus-visible:outline-2 focus-visible:outline-orange-300"><WandSparkles className="h-4 w-4" /> Lean önerilerini doldur</button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3.5 py-3">
            <div><p className="text-sm font-semibold text-stone-200">{store.extra_images ? "10 görsel paketi açık" : "5 görsel paketi"}</p><p className="mt-1 text-xs text-stone-500">İstersen önerileri aynen kullan, istersen her alanı kendin özelleştir.</p></div>
            {!store.extra_images && <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-white/10 px-3 text-xs font-semibold text-stone-300 transition hover:border-orange-300/30 hover:text-white"><input type="checkbox" checked={showTen} onChange={(event) => setShowTen(event.target.checked)} className="h-4 w-4 accent-orange-500" /> Ek 5 promptu hazırla</label>}
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            {prompts.slice(0, count).map((prompt, index) => (
              <label key={index} className="group rounded-xl border border-white/[0.08] bg-[#0d1217] p-3 transition focus-within:border-orange-300/45">
                <span className="flex items-center justify-between gap-2 text-xs font-bold text-stone-200"><span className="flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-md bg-orange-400/10 text-[11px] text-orange-300">{index + 1}</span> Görsel promptu</span><span className="font-normal text-stone-600">{prompt.length}/1000</span></span>
                <textarea value={prompt} onChange={(event) => setPrompts((current) => current.map((value, position) => position === index ? event.target.value : value))} rows={4} maxLength={1000} aria-label={`Görsel ${index + 1} promptu`} placeholder="Örn. Ürünü açık meşe masa üzerinde, yumuşak stüdyo ışığıyla, önden üç çeyrek açıdan göster..." className="mt-3 min-h-[106px] w-full resize-y rounded-lg border border-white/10 bg-[#080c10] px-3 py-2.5 text-sm font-normal leading-5 text-stone-100 outline-none transition placeholder:text-stone-600 focus:border-orange-300/60 focus:ring-2 focus:ring-orange-300/10" />
              </label>
            ))}
          </div>

          <div className="flex flex-col gap-3 border-t border-white/[0.08] pt-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex min-h-6 items-center gap-2 text-xs text-stone-400" role="status">{message ? <><Check className="h-4 w-4 text-emerald-400" /> {message}</> : <><Sparkles className="h-4 w-4 text-orange-300" /> Değişiklikler kaydedilmeden üretime girmez.</>}</div><button type="button" onClick={() => void save()} disabled={busy || !ready} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-bold text-[#101419] transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-40">{busy ? "Kaydediliyor..." : `${count} promptu kaydet`}</button></div>
        </div>
      )}
    </section>
  );
}
