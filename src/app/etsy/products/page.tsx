"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, RotateCcw, X, Loader2, ImageOff } from "lucide-react";
import { EtsyReady, useEtsyData, PageHeader, Empty } from "@/components/etsy/shared";
import { cn } from "@/lib/utils";
import { ETSY_UPLOAD_STALE_MESSAGE, isUploadInFlight, isUploadStale } from "@/lib/etsy/upload-stale";
import type { EtsyProduct, EtsyStore } from "@/types/etsyflow";

const uploadBadge: Record<string, { label: string; cls: string }> = {
  waiting: { label: "Sırada", cls: "text-yellow-400 bg-yellow-400/10 border-yellow-400/30" },
  processing: { label: "İşleniyor", cls: "text-blue-400 bg-blue-400/10 border-blue-400/30" },
  uploading: { label: "Yükleniyor", cls: "text-blue-400 bg-blue-400/10 border-blue-400/30" },
  uploaded: { label: "Paylaşıldı", cls: "text-green-400 bg-green-400/10 border-green-400/30" },
  cancelled: { label: "İptal", cls: "text-slate-500 bg-slate-800 border-slate-700" },
};

type FilterKey = "all" | "waiting" | "uploaded" | "failed";

/** EtsyFlow'un kendi Products.jsx'i (KODLAR/etsyflow-project) baz alındı. */
export default function EtsyProductsPage() {
  const { reload } = useEtsyData();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(24);
  const [total, setTotal] = useState(0);
  const [products, setProducts] = useState<EtsyProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<EtsyProduct | null>(null);
  const [selection, setSelection] = useState<{ all: boolean; ids: Set<string> }>({ all: false, ids: new Set() });
  const [bulkBusy, setBulkBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const requestId = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1);
      setSearch(query.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const loadProducts = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), filter, query: search });
      const response = await fetch(`/api/etsy/products?${params}`, { cache: "no-store" });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.data) throw new Error(body?.error ?? "Ürünler yüklenemedi");
      if (currentRequest !== requestId.current) return;
      const result = body.data as { products: EtsyProduct[]; total: number; pageSize: number };
      const lastPage = Math.max(1, Math.ceil(result.total / result.pageSize));
      if (page > lastPage) {
        setPage(lastPage);
        return;
      }
      setProducts(result.products);
      setTotal(result.total);
      setPageSize(result.pageSize);
      setError("");
    } catch (cause) {
      if (currentRequest === requestId.current) setError(cause instanceof Error ? cause.message : "Ürünler yüklenemedi");
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [filter, page, search]);

  useEffect(() => { void loadProducts(); }, [loadProducts]);

  const onChanged = () => {
    void loadProducts();
    reload();
  };

  const changeFilter = (next: FilterKey) => {
    setSelection({ all: false, ids: new Set() });
    setFilter(next);
    setPage(1);
  };
  const clearSelection = () => setSelection({ all: false, ids: new Set() });
  const toggleProduct = (id: string) => setSelection((current) => {
    if (current.all) return { all: false, ids: new Set(products.filter((item) => item.id !== id).map((item) => item.id)) };
    const ids = new Set(current.ids);
    if (ids.has(id)) ids.delete(id); else if (ids.size < 200) ids.add(id);
    return { all: false, ids };
  });
  const selectedCount = selection.all ? total : selection.ids.size;
  const deleteSelected = async () => {
    const count = selectedCount;
    if (!count) return;
    const mayIncludeUploaded = selection.all ? filter === "all" || filter === "uploaded" : products.some((p) => selection.ids.has(p.id) && p.upload_status === "uploaded");
    const detail = mayIncludeUploaded ? " Etsy'de yayında olan ilanlar silinmez, yalnız bu listeden kalkar." : "";
    if (!window.confirm(`${count} ürün silinsin mi? Bu işlem geri alınamaz.${detail}`)) return;
    setBulkBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/etsy/products", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(selection.all ? { all: true, filter, query: search } : { ids: [...selection.ids] }) });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.data) throw new Error(body?.error ?? "Ürünler silinemedi");
      clearSelection(); setNotice(`${body.data.deleted} ürün silindi${body.data.skipped ? ` · ${body.data.skipped} ürün şu an yüklendiği için silinmedi` : ""}`);
      // Sayfa değişince liste zaten yeniden çekilir; eski sayfanın isteği yeni sayfayı ezmesin.
      if (page === 1) await loadProducts(); else setPage(1);
      reload();
    } catch (cause) { setNotice(cause instanceof Error ? cause.message : "Ürünler silinemedi"); }
    finally { setBulkBusy(false); }
  };
  useEffect(() => { clearSelection(); }, [filter, search, page]);

  return (
    <EtsyReady>
      {(data) => {
        const storeOf = (id: string) => data.stores.find((s) => s.id === id);
        const failedCount = data.summary.failedProducts;

        return (
          <div>
            <PageHeader title="Ürünlerim" onRefresh={onChanged} />

            {failedCount > 0 && (
              <div className="mb-4 flex flex-wrap items-center gap-3 px-4 py-3 bg-red-500/8 border border-red-500/25 rounded-xl">
                <span className="text-red-400 text-lg">⚠️</span>
                <div className="flex-1 min-w-[10rem] text-sm text-red-400">
                  <strong>{failedCount}</strong> ürün hata verdi.
                  <span className="text-red-400/70 ml-1">&quot;Hatalı&quot; filtresinden bulup tekrar deneyebilirsin.</span>
                </div>
                <button
                  onClick={() => changeFilter("failed")}
                  className="text-xs font-bold text-red-400 border border-red-400/30 px-3 py-1.5 rounded-lg hover:bg-red-400/10 transition"
                >
                  Göster
                </button>
              </div>
            )}

            {/* Arama + Filtreler */}
            <div className="flex flex-wrap items-center gap-3 mb-5">
              <div className="relative w-full sm:w-72">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                <input
                  className="w-full pl-9 pr-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-lg text-slate-300 text-sm outline-none focus:border-[#f1641e]/50 transition"
                  placeholder="Ürün ara..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    ["all", "Tümü"],
                    ["waiting", "Sırada"],
                    ["uploaded", "Paylaşıldı"],
                    ["failed", `Hatalı${failedCount > 0 ? ` (${failedCount})` : ""}`],
                  ] as [FilterKey, string][]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => changeFilter(id)}
                    className={cn(
                      "px-3 py-2.5 sm:py-2 rounded-lg text-xs font-semibold border transition",
                      filter === id
                        ? id === "failed"
                          ? "bg-red-400/15 text-red-300 border-red-400/40"
                          : "bg-[#f1641e]/15 text-[#ff8a50] border-[#f1641e]/40"
                        : "bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-300 hover:border-slate-700"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Ürün Listesi */}
            <div className="mb-3 flex items-center justify-between text-xs text-stone-400">
              <span>{total.toLocaleString("tr-TR")} ürün</span>
              <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-700 px-3 text-sm font-semibold text-white">
                <input type="checkbox" checked={selection.all} disabled={loading || bulkBusy || total === 0} onChange={() => (selection.all ? clearSelection() : setSelection({ all: true, ids: new Set() }))} className="h-4 w-4 accent-orange-500" /> Tümünü seç
              </label>
              {loading && <span className="inline-flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Yükleniyor</span>}
            </div>
            {selectedCount > 0 && <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-white">
              <span>{selectedCount} ürün seçildi</span><button type="button" disabled={bulkBusy} onClick={() => void deleteSelected()} style={{ color: "#fff" }} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-red-600 px-3 font-semibold disabled:opacity-50">{bulkBusy && <Loader2 className="h-4 w-4 animate-spin" />} Seçilenleri sil ({selectedCount})</button><button type="button" disabled={bulkBusy} onClick={clearSelection} className="min-h-10 px-2">Vazgeç</button>
            </div>}
            {notice && <p role={notice.includes("silinemedi") ? "alert" : "status"} className="mb-3 text-sm text-stone-300">{notice}</p>}
            {error && <p role="alert" className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 sm:p-4">
              {loading ? (
                <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-orange-400" /></div>
              ) : error ? null : total === 0 && filter === "all" && !search ? (
                <Empty text="Henüz ürün yok." />
              ) : products.length === 0 ? (
                <Empty text="Filtreye uygun ürün bulunamadı." />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
                  {products.map((p) => (
                    <ProductCard
                      key={p.id}
                      product={p}
                      store={storeOf(p.store_id)}
                      onOpen={() => setSelected(p)}
                      onChanged={onChanged}
                      checked={selection.all || selection.ids.has(p.id)}
                      onToggle={() => toggleProduct(p.id)}
                    />
                  ))}
                </div>
              )}
            </div>

            {total > pageSize && (
              <nav aria-label="Ürün sayfaları" className="mt-5 flex items-center justify-between gap-3">
                <button onClick={() => setPage((value) => value - 1)} disabled={page === 1 || loading} className="rounded-lg border border-white/15 px-3 py-2 text-sm text-stone-200 disabled:opacity-40">Önceki</button>
                <span className="text-sm text-stone-400">{page} / {Math.ceil(total / pageSize)}</span>
                <button onClick={() => setPage((value) => value + 1)} disabled={page >= Math.ceil(total / pageSize) || loading} className="rounded-lg border border-white/15 px-3 py-2 text-sm text-stone-200 disabled:opacity-40">Sonraki</button>
              </nav>
            )}

            {selected && (
              <ProductDetailModal
                product={selected}
                store={storeOf(selected.store_id)}
                onClose={() => setSelected(null)}
                onChanged={() => {
                  onChanged();
                  setSelected(null);
                }}
              />
            )}
          </div>
        );
      }}
    </EtsyReady>
  );
}

function formatPrice(p: EtsyProduct) {
  if (p.price == null) return "—";
  const symbols: Record<string, string> = { TRY: "₺", USD: "$", EUR: "€", GBP: "£" };
  const sym = symbols[p.currency] ?? "";
  return `${sym}${Number(p.price).toLocaleString("tr-TR", { minimumFractionDigits: 2 })} ${p.currency}`;
}

async function callProductApi(id: string, method: "PATCH" | "DELETE", body?: object) {
  const res = await fetch(`/api/etsy/products/${id}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error(j.error ?? "İşlem başarısız");
  }
}

function ProductCard({
  product,
  store,
  onOpen,
  onChanged,
  checked,
  onToggle,
}: {
  product: EtsyProduct;
  store: EtsyStore | undefined;
  onOpen: () => void;
  onChanged: () => void;
  checked: boolean;
  onToggle: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const isFailed = product.status === "error";
  // "processing"/"uploading" sırasında eklenti üzerinde çalışıyor olabilir —
  // o anda requeue/sil butonlarını göstermiyoruz (yarış durumu, denetim 2026-08-06).
  const isInFlight = isUploadInFlight(product.upload_status);
  const isStuck = isUploadStale(product.upload_status, product.updated_at);
  const isUploaded = product.upload_status === "uploaded" && !isFailed;
  const badge = isFailed
    ? { label: "Hata", cls: "text-red-400 bg-red-400/10 border-red-400/30" }
    : isStuck
      ? { label: "Yarıda kaldı", cls: "text-amber-300 bg-amber-400/10 border-amber-400/30" }
    : (uploadBadge[product.upload_status ?? ""] ?? uploadBadge.waiting);

  async function requeue() {
    if (isStuck && !window.confirm(`${ETSY_UPLOAD_STALE_MESSAGE}. Etsy'de ilan yoksa Tamam'a bas.`)) return;
    setBusy(true);
    try {
      await callProductApi(product.id, "PATCH", { action: "requeue" });
      onChanged();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Hata");
    } finally {
      setBusy(false);
    }
  }

  async function del() {
    const confirmText = isUploaded
      ? "Bu ürün yalnız buradaki listenden kalkar. Etsy'deki ilanın yayında kalır; onu Etsy'den ayrıca silmelisin."
      : isStuck
        ? "Yükleme yarım kalmış olabilir. Önce Etsy'de bu ürün var mı kontrol et."
        : "Bu ürünü silmek istediğine emin misin?";
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    try {
      await callProductApi(product.id, "DELETE");
      onChanged();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Hata");
      setBusy(false);
    }
  }

  return (
    <div
      className={cn(
        "relative flex flex-col rounded-2xl border overflow-hidden transition-all duration-300 group",
        isFailed
          ? "border-red-500/30 bg-red-500/5 hover:border-red-500/50"
          : "border-slate-800 bg-slate-950/40 hover:border-[#f1641e]/30 hover:bg-slate-900/60"
      )}
    >
      <label className="absolute z-10 m-2 flex min-h-10 min-w-10 items-center justify-center rounded-lg bg-slate-950/80" onClick={(event) => event.stopPropagation()}>
        <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`${product.title} ürününü seç`} className="h-5 w-5 accent-orange-500" />
      </label>
      <button onClick={onOpen} className="aspect-[4/5] bg-slate-800 overflow-hidden relative border-b border-slate-800/50 text-left">
        {product.images?.[0] ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.images[0]}
            alt={product.title}
            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-slate-600 gap-2">
            <ImageOff className="w-6 h-6" />
            <span className="text-[10px] uppercase font-black tracking-widest opacity-50">Görsel Yok</span>
          </div>
        )}
        <div className="absolute top-3 right-3">
          <span className={cn("text-[10px] font-black px-2.5 py-1 rounded-lg border backdrop-blur-md", badge.cls)}>
            {badge.label}
          </span>
        </div>
      </button>

      <div className="p-4 flex flex-col flex-1">
        <div className="text-[13px] text-slate-100 font-bold leading-snug line-clamp-2 h-9 mb-2">
          {product.title || "Başlıksız ürün"}
        </div>

        {isStuck && <p className="text-[11px] text-amber-300 mb-2">{ETSY_UPLOAD_STALE_MESSAGE}.</p>}

        <div className="flex items-center justify-between mb-4 mt-auto">
          <div className="flex flex-col">
            <span className="text-[9px] text-slate-500 font-black uppercase tracking-tighter mb-0.5">Fiyat</span>
            <span className="text-sm font-black text-white">{formatPrice(product)}</span>
          </div>
          {store?.name && (
            <div className="text-right flex flex-col">
              <span className="text-[9px] text-slate-500 font-black uppercase tracking-tighter mb-0.5">Mağaza</span>
              <span className="text-[11px] font-bold text-[#f1641e]/80">{store.name}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 mt-auto">
          {busy ? (
            <div className="flex-1 flex items-center justify-center py-2.5">
              <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
            </div>
          ) : (
            <>
              {(isFailed || isStuck) && (
                <button
                  onClick={requeue}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-yellow-500/10 border border-yellow-400/30 text-yellow-400 text-[11px] font-black rounded-xl hover:bg-yellow-400 hover:text-black transition-all"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> TEKRAR DENE
                </button>
              )}
              <button
                onClick={onOpen}
                className="flex-1 py-2.5 bg-slate-800 border border-slate-700 text-slate-300 text-[11px] font-black rounded-xl hover:bg-slate-700 transition-all uppercase tracking-widest"
              >
                Detaylar
              </button>
              {(!isInFlight || isStuck) && (
                <button
                  onClick={del}
                  className="py-2.5 px-3 bg-red-500/10 border border-red-500/20 text-red-400 text-[11px] font-black rounded-xl hover:bg-red-500/20 transition-all"
                  title={isUploaded ? "Listeden kaldır" : "Sil"}
                >
                  {isUploaded ? "Listeden kaldır" : <X className="w-3.5 h-3.5" />}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ProductDetailModal({
  product,
  store,
  onClose,
  onChanged,
}: {
  product: EtsyProduct;
  store: EtsyStore | undefined;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const images = useMemo(() => product.images ?? [], [product.images]);
  const isUploaded = product.upload_status === "uploaded";
  const isInFlight = isUploadInFlight(product.upload_status);
  const isStuck = isUploadStale(product.upload_status, product.updated_at);

  async function requeue() {
    if (!window.confirm(`${ETSY_UPLOAD_STALE_MESSAGE}. Etsy'de ilan yoksa Tamam'a bas.`)) return;
    setBusy(true);
    try {
      await callProductApi(product.id, "PATCH", { action: "requeue" });
      onChanged();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Hata");
      setBusy(false);
    }
  }

  async function del() {
    const confirmText = isUploaded
      ? "Bu ürün yalnız buradaki listenden kalkar. Etsy'deki ilanın yayında kalır; onu Etsy'den ayrıca silmelisin."
      : isStuck
        ? "Yükleme yarım kalmış olabilir. Önce Etsy'de bu ürün var mı kontrol et."
        : "Bu ürünü silmek istediğine emin misin?";
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    try {
      await callProductApi(product.id, "DELETE");
      onChanged();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Hata");
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-md" onClick={onClose} />
      <div className="bg-slate-900 border border-slate-800 w-full max-w-4xl max-h-[90vh] rounded-3xl overflow-hidden relative shadow-2xl flex flex-col">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 w-10 h-10 bg-slate-800 hover:bg-red-500/20 hover:text-red-400 rounded-full flex items-center justify-center transition-all z-10"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex flex-col lg:flex-row h-full min-h-0 overflow-y-auto lg:overflow-hidden">
          <div className="w-full lg:w-1/2 bg-slate-950 lg:border-r border-b lg:border-b-0 border-slate-800 max-h-[45vh] lg:max-h-none overflow-y-auto p-4 sm:p-6 flex-shrink-0 lg:flex-shrink">
            <div className="space-y-4">
              {images.length === 0 ? (
                <div className="aspect-square rounded-2xl border border-slate-800 flex items-center justify-center text-slate-600">
                  <ImageOff className="w-8 h-8" />
                </div>
              ) : (
                images.map((url, i) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={i} src={url} className="w-full rounded-2xl border border-slate-800 shadow-lg" alt={`Görsel ${i + 1}`} />
                ))
              )}
            </div>
          </div>

          <div className="w-full lg:w-1/2 p-5 sm:p-8 lg:overflow-y-auto">
            <div className="mb-6">
              <div className="text-[10px] text-[#f1641e] font-black uppercase tracking-[0.2em] mb-2">Ürün Detayları</div>
              <h2 className="text-xl font-black text-white leading-tight mb-4">{product.title}</h2>
              <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                <div className="bg-[#f1641e]/10 border border-[#f1641e]/20 px-4 py-2 rounded-2xl">
                  <div className="text-[9px] text-[#f1641e] font-black uppercase tracking-tighter">Fiyat</div>
                  <div className="text-lg font-black text-white">{formatPrice(product)}</div>
                </div>
                {store?.name && (
                  <div className="bg-slate-800 border border-slate-700 px-4 py-2 rounded-2xl">
                    <div className="text-[9px] text-slate-500 font-black uppercase tracking-tighter">Mağaza</div>
                    <div className="text-sm font-bold text-slate-100">{store.name}</div>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-6">
              <div>
                <div className="text-[10px] text-slate-500 font-black uppercase tracking-widest mb-3 border-b border-slate-800 pb-2">
                  Açıklama
                </div>
                <div className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">
                  {product.description || "Bu ürün için açıklama bulunmuyor."}
                </div>
              </div>

              {product.tags && product.tags.length > 0 && (
                <div>
                  <div className="text-[10px] text-slate-500 font-black uppercase tracking-widest mb-3">Etiketler</div>
                  <div className="flex flex-wrap gap-2">
                    {product.tags.map((t) => (
                      <span key={t} className="px-3 py-1 bg-slate-800 text-slate-400 text-[10px] font-bold rounded-lg border border-slate-700">
                        #{t.trim()}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3 sm:gap-4 pt-4">
                <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800">
                  <div className="text-[9px] text-slate-500 font-black uppercase">SKU / ID</div>
                  <div className="text-xs font-mono text-slate-400 mt-1 truncate">{product.id}</div>
                </div>
                <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800">
                  <div className="text-[9px] text-slate-500 font-black uppercase">Kategori</div>
                  <div className="text-xs font-bold text-slate-400 mt-1">{product.category ?? "—"}</div>
                </div>
              </div>
            </div>

            {isStuck && <p role="status" className="mt-6 text-sm text-amber-300">{ETSY_UPLOAD_STALE_MESSAGE}.</p>}

            <div className="mt-8 sm:mt-10 flex flex-wrap gap-3">
              {product.etsy_listing_id && (
                <a
                  href={`https://www.etsy.com/listing/${product.etsy_listing_id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 basis-full sm:basis-0 py-4 bg-[#f1641e] text-[#0c0a09] text-center text-xs font-black rounded-2xl hover:bg-[#ff8a50] transition-all"
                >
                  Etsy&apos;de Görüntüle ↗
                </a>
              )}
              {isStuck && <button
                onClick={requeue}
                disabled={busy}
                className="py-4 px-5 bg-yellow-500/10 border border-yellow-400/30 text-yellow-400 text-xs font-black rounded-2xl hover:bg-yellow-400 hover:text-black transition-all disabled:opacity-50"
              >
                Tekrar dene
              </button>}
              {(!isInFlight || isStuck) && <button
                onClick={del}
                disabled={busy}
                className="py-4 px-5 bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-black rounded-2xl hover:bg-red-500/20 transition-all disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : isUploaded ? "Listeden kaldır" : "Sil"}
              </button>}
              <button
                onClick={onClose}
                className="py-4 px-5 bg-slate-800 text-slate-300 text-xs font-black rounded-2xl hover:bg-slate-700 transition-all"
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
