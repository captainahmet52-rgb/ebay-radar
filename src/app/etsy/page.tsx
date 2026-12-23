"use client";

import Link from "next/link";
import Image from "next/image";
import { ArrowRight, CheckCircle2, CircleDashed, Clock3, Package, Plus, ShoppingBag, Sparkles, Store } from "lucide-react";
import { EtsyReady, PageHeader } from "@/components/etsy/shared";
import type { EtsyOverview } from "@/types/etsyflow";
import { storeSelectionLabel } from "@/lib/etsy/store-selection";

function Dashboard({ data }: { data: EtsyOverview }) {
  const waiting = data.summary.waitingProducts;
  const uploaded = data.summary.uploadedProducts;
  const paid = data.stores.filter((store) => store.payment_status === "paid").length;
  const hasStore = data.stores.length > 0;
  const hasProduct = data.summary.totalProducts > 0;
  const nextLabel = !hasStore ? "Mağaza ekle" : paid === 0 ? "Mağazanı yönet" : !hasProduct ? "İlk ürününü üret" : "Ürünleri incele";
  const nextHref = hasProduct ? "/etsy/products" : "/etsy/stores";
  const firstStore = data.stores[0];

  return (
    <div className="space-y-6 pb-8">
      <PageHeader title="Etsy çalışma alanı" subtitle="Mağazanı, ürün üretimini ve yükleme sürecini tek yerden yönet." />

      <section aria-label="Başlangıç" className="relative overflow-hidden rounded-3xl border border-orange-400/20 bg-gradient-to-br from-slate-800 via-slate-900 to-slate-900 p-6 shadow-[0_20px_60px_rgba(0,0,0,0.24)] sm:p-8">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-orange-500/10 blur-3xl" />
        <div className="relative grid gap-8 lg:grid-cols-[minmax(0,1fr)_260px] lg:items-end">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-orange-300/20 bg-orange-400/10 px-3 py-1 text-xs font-semibold text-orange-200"><Sparkles className="h-3.5 w-3.5" /> Etsy otomasyonu</span>
            <h2 className="mt-5 max-w-xl text-3xl font-semibold leading-tight tracking-tight text-white sm:text-4xl">
              {hasStore ? "Mağazan hazır. Sıradaki adımı birlikte atalım." : "Etsy mağazanı burada büyütmeye başla."}
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-stone-300">
              {hasStore
                ? "Paket aktivasyonu ve katalog fiyatı hazır olduğunda ürünler üretilir, ardından eklenti kuyruğuna alınır."
                : "Önce mağaza bilgilerini ekle. Paket aktivasyonu ve katalog fiyatı hazır olduğunda ürün üretimi açılır."}
            </p>
            <Link href={nextHref} className="mt-6 inline-flex items-center gap-2 rounded-lg bg-orange-500 px-5 py-3 text-sm font-semibold text-[#120d2b] transition-colors hover:bg-orange-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300">
              {!hasStore && <Plus className="h-4 w-4" />}{nextLabel}<ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="rounded-2xl border border-white/10 bg-black/20 p-5">
            <p className="text-xs font-semibold uppercase tracking-widest text-stone-400">Kurulum durumu</p>
            <div className="mt-5 space-y-4">
              {[
                { label: "Mağaza eklendi", done: hasStore },
                { label: "Paket aktif", done: paid > 0 },
                { label: "İlk ürün hazır", done: hasProduct },
              ].map((step) => (
                <div key={step.label} className="flex items-center gap-3 text-sm">
                  {step.done ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> : <CircleDashed className="h-5 w-5 text-stone-500" />}
                  <span className={step.done ? "text-stone-100" : "text-stone-400"}>{step.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section aria-label="Etsy istatistikleri" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Mağazalar", value: data.stores.length, icon: Store, hint: paid + " paket aktif" },
          { label: "Ürünler", value: data.summary.totalProducts, icon: Package, hint: "Toplam hazırlanan" },
          { label: "Yükleme kuyruğu", value: waiting, icon: Clock3, hint: "Eklentiyi bekliyor" },
          { label: "Etsy'ye yüklendi", value: uploaded, icon: ShoppingBag, hint: "Yayına gönderilen" },
        ].map(({ label, value, icon: Icon, hint }) => (
          <div key={label} className="rounded-2xl border border-white/10 bg-slate-900 p-4 sm:p-5">
            <div className="flex items-start justify-between gap-2"><span className="text-xs font-medium text-stone-400">{label}</span><Icon className="h-4 w-4 text-orange-400" /></div>
            <p className="mt-4 text-3xl font-semibold tabular-nums tracking-tight text-white">{value}</p>
            <p className="mt-1 text-xs text-stone-500">{hint}</p>
          </div>
        ))}
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]">
        <section className="rounded-2xl border border-white/10 bg-slate-900 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div><h2 className="text-lg font-semibold text-white">Son ürünler</h2><p className="mt-1 text-xs text-stone-400">Hazırlanan ve yükleme bekleyen ürünler</p></div>
            <Link href="/etsy/products" className="shrink-0 text-xs font-semibold text-orange-300 hover:text-orange-200 focus-visible:outline-2 focus-visible:outline-orange-400">Tümünü gör <ArrowRight className="inline h-3.5 w-3.5" /></Link>
          </div>
          {hasProduct ? (
            <div className="mt-5 divide-y divide-white/10">
              {data.products.slice(0, 5).map((product) => {
                const failed = product.status === "error";
                const uploadedProduct = product.upload_status === "uploaded";
                const status = failed ? "Hata" : uploadedProduct ? "Yüklendi" : "Bekliyor";
                const statusClass = failed ? "bg-red-500/10 text-red-300" : uploadedProduct ? "bg-emerald-500/10 text-emerald-300" : "bg-amber-500/10 text-amber-300";
                return (
                  <div key={product.id} className="flex items-center gap-3 py-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-stone-800">
                      {product.images?.[0] ? <Image src={product.images[0]} alt="" width={48} height={48} unoptimized className="h-full w-full object-cover" /> : <Package className="h-6 w-6 text-stone-500" />}
                    </div>
                    <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-stone-100">{product.title}</p><p className="mt-0.5 text-xs text-stone-500">{data.stores.find((store) => store.id === product.store_id)?.name ?? "Mağaza"}</p></div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusClass}`}>{status}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="mt-5 rounded-xl border border-dashed border-white/15 px-5 py-9 text-center"><Package className="mx-auto h-8 w-8 text-stone-500" /><p className="mt-3 text-sm font-medium text-stone-200">Henüz ürün üretilmedi</p><p className="mt-1 text-xs text-stone-400">Mağaza ve paket hazır olunca ilk ürün burada görünür.</p></div>
          )}
        </section>

        <section className="rounded-2xl border border-white/10 bg-slate-900 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-white">Mağaza durumu</h2><p className="mt-1 text-xs text-stone-400">Üretim için gerekli adımlar</p></div><Store className="h-5 w-5 text-orange-400" /></div>
          {firstStore ? (
            <div className="mt-5 space-y-4">
              <div className="rounded-xl bg-white/5 p-4"><p className="truncate text-sm font-semibold text-white">{firstStore.name}</p><p className="mt-1 text-xs text-stone-400">{firstStore.category} · {storeSelectionLabel(firstStore.sub_category, firstStore.product_types)}</p></div>
              <div className="flex items-center justify-between border-b border-white/10 pb-3 text-sm"><span className="text-stone-400">Paket</span><span className={firstStore.payment_status === "paid" ? "font-medium text-emerald-300" : "font-medium text-amber-300"}>{firstStore.payment_status === "paid" ? "Aktif" : "Aktivasyon bekliyor"}</span></div>
              <div className="flex items-center justify-between border-b border-white/10 pb-3 text-sm"><span className="text-stone-400">Otomasyon</span><span className={firstStore.automation_active ? "font-medium text-emerald-300" : "font-medium text-stone-300"}>{firstStore.automation_active ? "Açık" : "Kapalı"}</span></div>
              <Link href="/etsy/stores" className="inline-flex items-center gap-2 text-sm font-semibold text-orange-300 hover:text-orange-200 focus-visible:outline-2 focus-visible:outline-orange-400">Mağazayı yönet <ArrowRight className="h-4 w-4" /></Link>
            </div>
          ) : (
            <div className="mt-5 rounded-xl border border-dashed border-white/15 p-5"><p className="text-sm text-stone-300">Bağlı mağaza bulunmuyor.</p><Link href="/etsy/stores" className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-orange-300 hover:text-orange-200"><Plus className="h-4 w-4" /> Mağaza ekle</Link></div>
          )}
          <div className="mt-6 border-t border-white/10 pt-5"><p className="text-xs font-medium text-stone-400">Siparişler</p><p className="mt-1 text-2xl font-semibold text-white">{data.summary.totalOrders}</p><Link href="/etsy/orders" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-orange-300 hover:text-orange-200">Siparişleri gör <ArrowRight className="h-3.5 w-3.5" /></Link></div>
        </section>
      </div>
    </div>
  );
}

export default function EtsyDashboardPage() {
  return <EtsyReady>{(data) => <Dashboard data={data} />}</EtsyReady>;
}
