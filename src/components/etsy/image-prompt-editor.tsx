"use client";

import { useState } from "react";
import { resolveEtsyImagePrompts, suggestEtsyImagePrompts } from "@/lib/etsy/image-prompts";
import type { EtsyStore } from "@/types/etsyflow";

export function EtsyImagePromptEditor({ store, onSaved }: { store: EtsyStore; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [showTen, setShowTen] = useState(Boolean(store.extra_images || store.image_prompts?.length === 10));
  const [prompts, setPrompts] = useState<string[]>(() =>
    resolveEtsyImagePrompts(store.category ?? "", store.sub_category ?? "", store.image_prompts ?? [], 10),
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const count: 5 | 10 = showTen || store.extra_images ? 10 : 5;
  const ready = prompts.slice(0, count).every((prompt) => prompt.trim().length >= 12);
  const savedCount = store.image_prompts?.length ?? 0;

  function suggest() {
    const suggestions = suggestEtsyImagePrompts(store.category ?? "", store.sub_category ?? "", count);
    setPrompts((current) => current.map((prompt, index) => index < count ? suggestions[index] : prompt));
    setMessage("Lean önerileri alanlara eklendi. İstersen düzenleyip kaydet.");
  }

  async function save() {
    if (!ready) {
      setMessage(`Her görsel için en az 12 karakterlik ayrı bir prompt yaz veya Lean önerilerini doldur.`);
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/etsy/stores/${store.id}/image-prompts`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompts: prompts.slice(0, count).map((prompt) => prompt.trim()) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error === "validation" ? result.issues?.[0]?.message : result.error);
      setMessage(`${count} görsel promptu kaydedildi.`);
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Promptlar kaydedilemedi");
    } finally {
      setBusy(false);
    }
  }

  return <div className="mt-4 rounded-xl border border-orange-400/20 bg-orange-500/5 p-3">
    <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open}
      className="flex w-full items-center justify-between gap-2 text-left text-sm font-semibold text-orange-200">
      <span>Görsel promptları · {savedCount ? `${Math.min(savedCount, store.extra_images ? 10 : 5)}/${store.extra_images ? 10 : 5} kayıtlı` : "Lean önerileri hazır"}</span>
      <span aria-hidden>{open ? "−" : "+"}</span>
    </button>
    {open && <div className="mt-3 space-y-3">
      <p className="text-xs leading-relaxed text-stone-300">
        Her prompt bir görselin açısını, ışığını ve ortamını belirler. Böylece aynı ürün için farklı fotoğraflar
        üretilebilir. 3D ürünlerde katalog referansı, fotoğraftan üretimde yüklediğin fotoğraf esas alınır.
        Ürünün kimliğini değiştiren talimatlar uygulanmaz.
      </p>
      <p className="text-xs text-orange-200">Bir şey yazmazsan Lean’in hazır önerileri kullanılır. 10 görsel seçeneğinde ek 5 öneri de otomatik hazırlanır.</p>
      {!store.extra_images && <label className="flex items-center gap-2 text-xs text-stone-300">
        <input type="checkbox" checked={showTen} onChange={(event) => setShowTen(event.target.checked)} />
        10 görsel seçeneği için ek 5 promptu da hazırla
      </label>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={suggest} className="rounded-lg border border-orange-400/40 px-3 py-2 text-xs font-semibold text-orange-200 hover:bg-orange-400/10">
          Lean önerilerini kullan
        </button>
        <span className="text-xs text-stone-400">Bu düğme görünen alanları Lean önerileriyle değiştirir.</span>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {prompts.slice(0, count).map((prompt, index) => <label key={index} className="block text-xs font-semibold text-stone-300">
          Görsel {index + 1} promptu
          <textarea value={prompt} onChange={(event) => setPrompts((current) => current.map((value, position) => position === index ? event.target.value : value))}
            rows={3} maxLength={1000} placeholder={index === 0 ? "Örn. Açık renk fonda üç çeyrek açıdan, yumuşak stüdyo ışığıyla ürün fotoğrafı" : "Bu görselin açısını ve ortamını tarif et"}
            className="mt-1 w-full resize-y rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-sm font-normal text-stone-100 outline-none focus:border-orange-400" />
        </label>)}
      </div>
      <button type="button" onClick={() => void save()} disabled={busy || !ready}
        className="rounded-lg bg-orange-500 px-4 py-2 text-xs font-bold text-stone-950 disabled:opacity-50">
        {busy ? "Kaydediliyor..." : `${count} promptu kaydet`}
      </button>
      {message && <p role="status" className="text-xs text-orange-200">{message}</p>}
    </div>}
  </div>;
}
