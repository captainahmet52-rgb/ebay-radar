"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Loader2, RotateCcw, CheckCircle2, AlertTriangle, ImagePlus } from "lucide-react";
import { EtsyReady, PageHeader, Empty, InfoCard } from "@/components/etsy/shared";
import { cn } from "@/lib/utils";
import type { EtsyStore } from "@/types/etsyflow";
import { ETSY_CUSTOM_CATEGORY } from "@/lib/etsy-catalog";

interface PhotoItem {
  id: string;
  etsyStoreId: string;
  price: number;
  currency: string;
  originalUrl: string;
  sceneUrls: string[];
  scenesDone: number;
  scenesTotal: number;
  status: "processing" | "queued" | "failed";
  title: string | null;
  tags: string[];
  error: string | null;
  createdAt: string;
  scheduledAt: string | null;
}

const MAX_MB = 5;
const REFRESH_MS = 15_000;

function statusLine(item: PhotoItem): { text: string; cls: string } {
  if (item.status === "queued") return { text: "Etsy yükleme sırasında", cls: "text-green-400" };
  if (item.status === "failed") return { text: "Olmadı", cls: "text-red-400" };
  if (!item.title) return { text: "AI başlık ve etiketleri yazıyor…", cls: "text-blue-400" };
  return { text: `Ortam görselleri hazırlanıyor (${item.scenesDone}/${item.scenesTotal})…`, cls: "text-blue-400" };
}

export default function PhotoProductPage() {
  const [items, setItems] = useState<PhotoItem[]>([]);
  const [configured, setConfigured] = useState(true);
  const [storeId, setStoreId] = useState("");
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/etsy/photo-products", { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { configured: boolean; items: PhotoItem[] };
    setConfigured(data.configured);
    setItems(data.items);
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  function pick(f: File | null) {
    setMsg(null);
    if (!f) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) {
      setMsg({ ok: false, text: "Yalnız JPG, PNG veya WEBP fotoğraf yükleyebilirsin." });
      return;
    }
    if (f.size > MAX_MB * 1024 * 1024) {
      setMsg({ ok: false, text: `Fotoğraf en fazla ${MAX_MB} MB olabilir.` });
      return;
    }
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }

  async function submit(stores: EtsyStore[]) {
    const store = storeId || stores[0]?.id;
    if (!file || !store || !price) return;
    setBusy(true);
    setMsg(null);
    const body = new FormData();
    body.set("photo", file);
    body.set("storeId", store);
    body.set("price", price);
    if (note.trim()) body.set("note", note.trim());
    try {
      const res = await fetch("/api/etsy/photo-products", { method: "POST", body });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setMsg({ ok: false, text: data.error ?? "Olmadı, tekrar dene." });
        return;
      }
      const imageCount = stores.find((item) => item.id === store)?.extra_images ? 10 : 5;
      setMsg({ ok: true, text: `Tamam! AI başlık ve etiketleri yazıp ${imageCount - 1} ortam görseli hazırlıyor. Gerçek fotoğrafınla birlikte ${imageCount} görsel olacak.` });
      setFile(null);
      setPreview(null);
      setNote("");
      setPrice("");
      if (fileRef.current) fileRef.current.value = "";
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function retry(id: string) {
    const res = await fetch(`/api/etsy/photo-products/${id}`, { method: "POST" });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setMsg({ ok: false, text: data.error ?? "Tekrar denenemedi." });
    }
    await load();
  }

  return (
    <EtsyReady>
      {(data) => {
        const stores = data.stores.filter((store) => store.category === ETSY_CUSTOM_CATEGORY);
        const currencyOf = (id: string) => stores.find((s) => s.id === id)?.currency ?? "USD";
        const selectedStore = storeId || stores[0]?.id || "";
        return (
          <>
            <PageHeader
              title="Kendi Ürünlerim"
              subtitle={`Tek fotoğraf ve kısa açıklama yükle. AI başlık, açıklama ve 13 etiket hazırlar; paket aralığına göre ${stores.find((store) => store.id === (storeId || stores[0]?.id))?.extra_images ? 10 : 5} görsel üretip Ürünlerim'e aktarır.`}
            />

            {!configured && (
              <InfoCard
                title="AI servisi henüz açılmadı"
                text="Yönetici AI anahtarlarını girince bu özellik çalışır."
              />
            )}

            {stores.length === 0 ? (
              <Empty text="Önce Mağazalarım sayfasından Kendi Ürünlerim kategorisinde bir mağaza ekle." />
            ) : (
              <div className="bg-[#1c1917] border border-[#292524] rounded-xl p-4 sm:p-5 mb-8 grid gap-5 md:grid-cols-[220px_1fr]">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="aspect-square w-full max-w-[16rem] mx-auto md:mx-0 md:max-w-none rounded-xl border-2 border-dashed border-[#44403c] hover:border-[#f1641e]/60 transition flex items-center justify-center overflow-hidden bg-[#0c0a09]"
                >
                  {preview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={preview} alt="Seçilen fotoğraf" className="w-full h-full object-cover" />
                  ) : (
                    <span className="flex flex-col items-center gap-2 text-stone-400 text-sm">
                      <ImagePlus className="w-8 h-8" />
                      Fotoğraf seç
                      <span className="text-xs text-stone-500">JPG / PNG / WEBP, en fazla {MAX_MB} MB</span>
                    </span>
                  )}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => pick(e.target.files?.[0] ?? null)}
                />

                <div className="flex flex-col gap-4">
                  <label className="text-sm text-stone-300">
                    Mağaza
                    <select
                      value={selectedStore}
                      onChange={(e) => setStoreId(e.target.value)}
                      className="mt-1.5 w-full px-3 py-2.5 bg-[#0c0a09] border border-[#292524] rounded-lg text-[#d6d3d1] text-sm outline-none focus:border-[#f1641e]/50"
                    >
                      {stores.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm text-stone-300">
                    Satış fiyatı ({currencyOf(selectedStore)})
                    <input
                      inputMode="decimal"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      placeholder="örn. 24.90"
                      className="mt-1.5 w-full px-3 py-2.5 bg-[#0c0a09] border border-[#292524] rounded-lg text-[#d6d3d1] text-sm outline-none focus:border-[#f1641e]/50"
                    />
                  </label>
                  <label className="text-sm text-stone-300">
                    Ürün hakkında kısa not <span className="text-stone-500">(isteğe bağlı — malzeme, ölçü, el yapımı mı…)</span>
                    <textarea
                      value={note}
                      maxLength={300}
                      onChange={(e) => setNote(e.target.value)}
                      rows={3}
                      placeholder="örn. El örgüsü yün bere, yetişkin boyu, 5 renk var"
                      className="mt-1.5 w-full px-3 py-2.5 bg-[#0c0a09] border border-[#292524] rounded-lg text-[#d6d3d1] text-sm outline-none focus:border-[#f1641e]/50 resize-none"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busy || !file || !price || !configured}
                    onClick={() => void submit(stores)}
                    className="w-full sm:w-auto sm:self-start inline-flex items-center justify-center gap-2 px-5 py-3 sm:py-2.5 rounded-lg bg-[#f1641e] hover:bg-[#d65212] text-white text-sm font-bold transition disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                    Ürünü oluştur
                  </button>
                  {msg && <p className={cn("text-sm", msg.ok ? "text-green-400" : "text-red-400")}>{msg.text}</p>}
                </div>
              </div>
            )}

            <h2 className="text-lg font-bold mb-3">Son eklediklerin</h2>
            {items.length === 0 ? (
              <Empty text="Henüz fotoğraftan ürün eklemedin." />
            ) : (
              <div className="grid gap-3">
                {items.map((item) => {
                  const st = statusLine(item);
                  const photos = [item.originalUrl, ...item.sceneUrls];
                  return (
                    <div key={item.id} className="bg-[#1c1917] border border-[#292524] rounded-xl p-3.5 sm:p-4 flex flex-col gap-3">
                      <div className="flex gap-2 overflow-x-auto">
                        {photos.map((src) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img key={src} src={src} alt="" className="w-20 h-20 rounded-lg object-cover border border-[#292524] shrink-0" />
                        ))}
                        {item.status === "processing" &&
                          Array.from({ length: 3 - item.sceneUrls.length }, (_, i) => (
                            <div
                              key={i}
                              className="w-20 h-20 rounded-lg border border-dashed border-[#44403c] flex items-center justify-center shrink-0"
                            >
                              <Loader2 className="w-4 h-4 animate-spin text-stone-500" />
                            </div>
                          ))}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-sm truncate">{item.title ?? "Başlık hazırlanıyor…"}</p>
                        <p className="text-xs text-stone-500 mt-0.5">
                          {item.price.toFixed(2)} {item.currency}
                          {item.tags.length > 0 && ` · ${item.tags.slice(0, 5).join(", ")}…`}
                        </p>
                        <p className={cn("text-xs mt-1.5 flex items-center gap-1.5", st.cls)}>
                          {item.status === "queued" ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : item.status === "failed" ? (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          ) : (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          )}
                          {item.status === "processing" && item.scheduledAt && new Date(item.scheduledAt).getTime() > Date.now() ? `Sıradaki üretim: ${new Date(item.scheduledAt).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}` : st.text}
                          {item.status === "failed" && item.error && <span className="text-stone-500">— {item.error}</span>}
                        </p>
                      </div>
                      {item.status === "failed" && (
                        <button
                          type="button"
                          onClick={() => void retry(item.id)}
                          className="self-start inline-flex items-center gap-1.5 text-xs font-bold text-[#ff8a50] border border-[#f1641e]/40 px-3 py-2.5 sm:py-1.5 rounded-lg hover:bg-[#f1641e]/10 transition"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Tekrar dene
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        );
      }}
    </EtsyReady>
  );
}
