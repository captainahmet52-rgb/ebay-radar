"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/etsy/shared";
import { ETSY_CATALOG } from "@/lib/etsy-catalog";
import { CHINA_CATALOG } from "@/lib/etsy/china-catalog";
import type { RadarResponse, RadarTab } from "@/types/etsy-radar";
import { ProductCard, ShopCard } from "@/components/etsy/radar/cards";
import { AliSearch } from "@/components/etsy/radar/ali-search";
import { ResearchView } from "@/components/etsy/radar/research-view";

const categories = ETSY_CATALOG.filter((item) => item.name !== "Digital" && item.name !== "Kendi Ürünlerim");
const chinaCategories = CHINA_CATALOG.map((item) => ({ name: item.name, subCategories: item.searches.map((s) => s.name) }));
const focusClass = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400";

// Dizi: "1688" gibi sayı görünümlü anahtar nesnede en başa geçip sırayı bozar.
// panel olmayan bölümler radar kataloğunu (/api/etsy/radar) gösterir.
const SECTIONS = [
  { id: "ours", label: "Bizim ürünler", search: "", subtitle: "Etsy'de neyin sattığını gör, o türden kendi tasarımını üret." },
  { id: "china", label: "Çin", search: "?section=china&only200=1", subtitle: "Etsy'de çok satan, Çin'den bulunabilecek ürünler." },
  { id: "ali", label: "AliExpress", search: "?section=ali", subtitle: "AliExpress'te türe göre en çok satan ürünler.", panel: <AliSearch /> },
  { id: "ali-ara", label: "AliExpress'te Araştır", search: "?section=ali-ara", subtitle: "Bir kelime yaz, AliExpress'teki ürünleri tek klasörde topla.", panel: <ResearchView key="aliexpress" source="aliexpress" /> },
  { id: "1688", label: "1688'de Ara", badge: "Önerilen", search: "?section=1688", subtitle: "Bir kelime yaz, 1688'deki toptan ürünleri tek klasörde topla.", panel: <ResearchView key="1688" source="1688" /> },
];

export function RadarView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/kaptan/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { kaptan?: "admin" | "operator" | null } | null) => { if (alive) setIsAdmin(d?.kaptan === "admin"); })
      .catch(() => { if (alive) setIsAdmin(false); });
    return () => { alive = false; };
  }, []);
  const requested = SECTIONS.find((item) => item.id === params.get("section")) ?? SECTIONS[0];
  const active = isAdmin === true ? requested : SECTIONS[0];
  const section = active.id;
  const usesRadar = !active.panel;
  const china = section === "china";
  const sectionCategories = china ? chinaCategories : categories;
  // Oturum yüklenirken Çin bağlantısı yanlışlıkla bizim bölümü istemesin.
  const waiting = isAdmin === null && requested.id !== "ours";
  const [response, setResponse] = useState<RadarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [query, setQuery] = useState(params.get("q") ?? "");
  const category = params.get("category") ?? "";
  const subCategory = params.get("subCategory") ?? "";
  const tab: RadarTab = params.get("tab") === "shops" ? "shops" : "products";
  const onlyBestseller = params.get("onlyBestseller") === "1";
  const onlyYoungFast = params.get("onlyYoungFast") === "1";
  const only200 = params.get("only200") === "1";
  const selectedCategory = sectionCategories.find((item) => item.name === category);

  useEffect(() => {
    setQuery(params.get("q") ?? "");
  }, [params]);

  const updateParams = useCallback((updates: Record<string, string | null>, resetPage = false, replace = false) => {
    const next = new URLSearchParams(params.toString());
    Object.entries(updates).forEach(([key, value]) => value ? next.set(key, value) : next.delete(key));
    if (resetPage) next.set("page", "1");
    const href = `${pathname}?${next.toString()}`;
    if (replace) router.replace(href, { scroll: false });
    else router.push(href, { scroll: false });
  }, [params, pathname, router]);

  useEffect(() => {
    if (query === (params.get("q") ?? "")) return;
    const timer = window.setTimeout(() => updateParams({ q: query || null }, true, true), 300);
    return () => window.clearTimeout(timer);
  }, [query, params, updateParams]);

  useEffect(() => {
    if (waiting || !usesRadar) return;
    const controller = new AbortController();
    const search = new URLSearchParams(params.toString());
    if (section === "china") search.set("section", section);
    else search.delete("section");
    setLoading(true);
    setError(false);
    fetch(`/api/etsy/radar?${search.toString()}`, { signal: controller.signal })
      .then(async (result) => {
        if (!result.ok) throw new Error("Radar yüklenemedi");
        return result.json() as Promise<{ data: RadarResponse }>;
      })
      .then((result) => setResponse(result.data))
      .catch((reason: unknown) => { if (!(reason instanceof DOMException && reason.name === "AbortError")) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [params, retryKey, section, usesRadar, waiting]);

  const updateQuery = (value: string) => setQuery(value);
  const clearFilters = () => { setQuery(""); router.push(china ? `${pathname}?section=china` : pathname, { scroll: false }); };

  return <main className="min-w-0 space-y-5 pb-8">
    <PageHeader title="Etsy Radarı" subtitle={active.subtitle} />
    <p className="rounded-xl border border-orange-300/15 bg-orange-400/[0.04] px-4 py-3 text-xs leading-5 text-stone-400">{section !== "ours" ? "Bu bölümü şimdilik yalnız yönetici görür." : "Radardaki ürünün kopyası değil, o türden sana özel yeni bir tasarım üretilir."}</p>
    {isAdmin && <div role="group" aria-label="Bölüm" className="flex flex-wrap gap-2">
      {SECTIONS.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-pressed={section === item.id}
          onClick={() => router.push(`${pathname}${item.search}`, { scroll: false })}
          className={`rounded-xl border px-3 py-2 text-xs font-semibold ${focusClass} ${section === item.id ? "border-orange-400/50 bg-orange-400/10 text-orange-200" : "border-white/10 bg-white/[0.025] text-stone-300"}`}
        >
          {item.label}
          {item.badge && <span className="ml-2 rounded-full bg-orange-400/20 px-2 py-0.5 text-[10px] text-orange-100">{item.badge}</span>}
        </button>
      ))}
    </div>}
    {active.panel ?? <>
    <section aria-label="Kategori" className="flex min-w-0 flex-wrap gap-2">
      {[{ name: "", productCount: response?.summary.categories.reduce((sum, item) => sum + item.productCount, 0) ?? 0 }, ...sectionCategories.map((item) => ({ name: item.name, productCount: response?.summary.categories.find((entry) => entry.name === item.name)?.productCount ?? 0 }))].map((item) => (
        <button key={item.name || "all"} aria-pressed={category === item.name} onClick={() => updateParams({ category: item.name || null, subCategory: null }, true)} className={`rounded-xl border px-3 py-2 text-xs font-semibold ${focusClass} ${category === item.name ? "border-orange-400/50 bg-orange-400/10 text-orange-200" : "border-white/10 bg-white/[0.025] text-stone-300"}`}>
          {item.name || "Tümü"} <span className="ml-1 text-stone-500">{item.productCount}</span>
        </button>
      ))}
      {category && <select aria-label="Alt kategori" value={subCategory} onChange={(event) => updateParams({ subCategory: event.target.value || null }, true)} className={`max-w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-stone-200 ${focusClass}`}><option value="">Tüm alt kategoriler</option>{selectedCategory?.subCategories.map((item) => <option key={item} value={item}>{item}</option>)}</select>}
    </section>
    {response && <Summary response={response} />}
    <div className="flex border-b border-white/10" role="tablist" aria-label="Radar görünümü">
      {(["products", "shops"] as const).map((value) => <button key={value} role="tab" aria-selected={tab === value} onClick={() => updateParams({ tab: value, sort: null, page: "1" }, true)} className={`min-h-11 border-b-2 px-4 text-sm font-semibold ${focusClass} ${tab === value ? "border-orange-400 text-orange-200" : "border-transparent text-stone-400"}`}>{value === "products" ? "Ürünler" : "Mağazalar"}</button>)}
    </div>
    <section className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <label className="relative min-w-0 flex-1 sm:max-w-sm"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500" /><input value={query} onChange={(event) => updateQuery(event.target.value)} placeholder="Ara..." aria-label="Radarda ara" className={`min-h-11 w-full rounded-xl border border-white/10 bg-slate-900 pl-9 pr-3 text-sm text-white placeholder:text-stone-500 ${focusClass}`} /></label>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <select aria-label="Sıralama" value={params.get("sort") ?? (tab === "products" ? "bestseller" : "daily")} onChange={(event) => updateParams({ sort: event.target.value }, true)} className={`min-h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-900 px-3 text-xs text-stone-200 sm:flex-none ${focusClass}`}>
          {tab === "products" ? <>{[["bestseller", "Çok satan önce"], ["searches", "En çok aramada çıkan"], ["reviews", "En çok yorum alan"], ["newest", "En yeni bulunan"], ["rising", "Yeni çıkıp yükselen"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</> : <>{[["daily", "Günlük satış"], ["total", "Toplam satış"], ["newest", "En yeni bulunan"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</>}
        </select>
        {tab === "products" ? <button aria-pressed={onlyBestseller} onClick={() => updateParams({ onlyBestseller: onlyBestseller ? null : "1" }, true)} className={`min-h-10 rounded-xl border px-3 text-xs font-semibold ${focusClass} ${onlyBestseller ? "border-orange-400/50 bg-orange-400/10 text-orange-200" : "border-white/10 text-stone-300"}`}>Yalnız Bestseller</button> : <><button aria-pressed={onlyYoungFast} onClick={() => updateParams({ onlyYoungFast: onlyYoungFast ? null : "1" }, true)} className={`min-h-10 rounded-xl border px-3 text-xs font-semibold ${focusClass} ${onlyYoungFast ? "border-orange-400/50 bg-orange-400/10 text-orange-200" : "border-white/10 text-stone-300"}`}>Yeni ve hızlı</button><button aria-pressed={only200} onClick={() => updateParams({ only200: only200 ? null : "1" }, true)} className={`min-h-10 rounded-xl border px-3 text-xs font-semibold ${focusClass} ${only200 ? "border-orange-400/50 bg-orange-400/10 text-orange-200" : "border-white/10 text-stone-300"}`}>Son 1 yılda 200+ satış</button></>}
      </div>
    </section>
    {loading ? <Skeletons /> : error ? <div role="alert" className="rounded-2xl border border-red-400/20 bg-slate-900 p-6 text-center"><p className="text-sm text-red-200">Radar verileri yüklenemedi.</p><button onClick={() => setRetryKey((value) => value + 1)} className={`mt-3 inline-flex items-center gap-2 text-sm text-orange-200 ${focusClass}`}><RefreshCw className="h-4 w-4" /> Tekrar dene</button></div> : response && response.summary.categories.reduce((sum, item) => sum + item.productCount, 0) === 0 && response.summary.shops === 0 ? <Empty text={china ? "Çin ürünleri henüz toplanmadı. Etsy Radar eklentisi çalıştıkça burada görünecek." : "Radar yeni kuruluyor. Ürün ve mağazalar toplandıkça burada görünecek."} /> : response && response.total === 0 ? <div className="rounded-2xl border border-dashed border-white/15 px-5 py-10 text-center text-sm text-stone-400">Bu seçimde sonuç yok<button onClick={clearFilters} className={`ml-2 font-semibold text-orange-200 ${focusClass}`}>Süzgeci temizle</button></div> : response && <>
      {tab === "products" ? <div className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-5">{response.products.map((product) => <ProductCard key={product.listingId} product={product} category={category || product.category} subCategory={subCategory || product.subCategory} />)}</div> : <div className="space-y-3">{response.shops.map((shop) => <ShopCard key={shop.shopName} shop={shop} />)}</div>}
      <Pagination page={response.page} pageSize={response.pageSize} total={response.total} onPage={(next) => updateParams({ page: String(next) })} />
    </>}
    </>}
  </main>;
}

function Summary({ response }: { response: RadarResponse }) {
  const { summary } = response;
  return <section aria-label="Radar özeti" className="grid grid-cols-2 gap-2 sm:grid-cols-5">{[["Ürün", summary.products], ["Bestseller", summary.bestsellers], ["Mağaza", summary.shops], ["Yeni ve hızlı mağaza", summary.youngFastShops]].map(([label, value]) => <div key={String(label)} className="rounded-xl border border-white/[0.08] bg-slate-900 px-3 py-3"><p className="text-xl font-bold tabular-nums text-white">{value}</p><p className="mt-1 text-[11px] text-stone-400">{label}</p></div>)}{summary.updatedAt && <div className="col-span-2 rounded-xl border border-white/[0.08] bg-slate-900 px-3 py-3 sm:col-span-1"><p className="text-sm font-semibold text-white">{relativeTime(summary.updatedAt)}</p><p className="mt-1 text-[11px] text-stone-400">Son güncelleme</p></div>}</section>;
}

function relativeTime(value: string) { const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000)); if (seconds < 60) return "Az önce"; if (seconds < 3600) return `${Math.floor(seconds / 60)} dk önce`; if (seconds < 86400) return `${Math.floor(seconds / 3600)} sa önce`; return `${Math.floor(seconds / 86400)} gün önce`; }
function Empty({ text }: { text: string }) { return <p className="rounded-2xl border border-dashed border-white/15 bg-slate-900 px-5 py-12 text-center text-sm text-stone-400">{text}</p>; }
function Skeletons() { return <div aria-label="Yükleniyor" className="grid grid-cols-2 gap-3 lg:grid-cols-5">{Array.from({ length: 10 }, (_, index) => <div key={index} className="animate-pulse overflow-hidden rounded-2xl border border-white/10 bg-slate-900"><div className="aspect-square bg-white/[0.06]" /><div className="space-y-2 p-3"><div className="h-3 w-4/5 rounded bg-white/[0.08]" /><div className="h-3 w-2/3 rounded bg-white/[0.06]" /></div></div>)}</div>; }
function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) { const pages = Math.max(1, Math.ceil(total / pageSize)); return <nav aria-label="Sayfalama" className="flex items-center justify-center gap-3 py-2"><button disabled={page <= 1} onClick={() => onPage(page - 1)} className={`min-h-10 rounded-xl border border-white/10 px-3 text-sm text-stone-300 disabled:opacity-40 ${focusClass}`}>Önceki</button><span aria-current="page" className="text-sm tabular-nums text-stone-400">{page} / {pages}</span><button disabled={page >= pages} onClick={() => onPage(page + 1)} className={`min-h-10 rounded-xl border border-white/10 px-3 text-sm text-stone-300 disabled:opacity-40 ${focusClass}`}>Sonraki</button></nav>; }
