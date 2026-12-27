"use client";

import Link from "next/link";
import Image from "next/image";
import type { CSSProperties } from "react";
import { ArrowRight, CheckCircle2, CircleDashed, Package, Plus, Store } from "lucide-react";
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
  const photos = data.products.flatMap((product) => product.images?.[0] ? [product.images[0]] : []).slice(0, 3);

  return (
    <div className="ln-etsy ln-etsy-yigin pb-8">
      <PageHeader title="Etsy çalışma alanı" subtitle="Mağazanı, ürün üretimini ve yükleme sürecini tek yerden yönet." />

      <section aria-label="Başlangıç" className="ln-blok ln-b1 ln-sahne">
        <div>
          <h2>{hasStore ? "Mağazan hazır. Sıradaki adımı birlikte atalım." : "Etsy mağazanı burada büyütmeye başla."}</h2>
          <p className="mt-3 max-w-xl text-[15px] leading-6">
            {hasStore
              ? "Paket aktivasyonu ve katalog fiyatı hazır olduğunda ürünler üretilir, ardından eklenti kuyruğuna alınır."
              : "Önce mağaza bilgilerini ekle. Paket aktivasyonu ve katalog fiyatı hazır olduğunda ürün üretimi açılır."}
          </p>
          <ul className="ln-adimlar" aria-label="Kurulum durumu">
            {[
              { label: "Mağaza eklendi", done: hasStore },
              { label: "Paket aktif", done: paid > 0 },
              { label: "İlk ürün hazır", done: hasProduct },
            ].map((step) => (
              <li key={step.label} data-tamam={step.done}>
                {step.done ? <CheckCircle2 className="h-4 w-4" /> : <CircleDashed className="h-4 w-4" />}
                {step.label}<span className="sr-only">: {step.done ? "tamam" : "bekliyor"}</span>
              </li>
            ))}
          </ul>
          <Link href={nextHref} className="ln-cta focus-visible:outline-2 focus-visible:outline-offset-2">
            {!hasStore && <Plus className="h-4 w-4" />}{nextLabel}<ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        {photos.length > 0 ? (
          <div className="ln-yelpaze" aria-hidden>
            {photos.map((src, n) => (
              <span key={n} style={{ "--i": [0, -1, 1][n], "--a": Math.abs([0, -1, 1][n]!) } as CSSProperties}>
                <Image src={src} alt="" width={180} height={225} unoptimized />
              </span>
            ))}
          </div>
        ) : <Image src="/brand/ahtapot-ana.webp" alt="" width={240} height={240} className="mx-auto h-auto w-44 lg:w-60" />}
      </section>

      <section aria-label="Etsy istatistikleri" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Mağazalar", value: data.stores.length, hint: paid + " paket aktif", tone: 2 },
          { label: "Ürünler", value: data.summary.totalProducts, hint: "Toplam hazırlanan", tone: 3 },
          { label: "Yükleme kuyruğu", value: waiting, hint: "Eklentiyi bekliyor", tone: 4 },
          { label: "Etsy'ye yüklendi", value: uploaded, hint: "Yayına gönderilen", tone: 5 },
        ].map(({ label, value, hint, tone }) => (
          <div key={label} className={`ln-blok ln-b${tone} ln-sayi`}>
            <span>{label}</span>
            <b>{value}</b>
            <small>{hint}</small>
          </div>
        ))}
      </section>

      <section className="ln-kutu ln-ic">
        <div className="flex items-center justify-between gap-3">
          <div><h2 className="text-2xl font-extrabold text-white">Son ürünler</h2><p className="mt-1 text-[13px] text-stone-400">Hazırlanan ve yükleme bekleyen ürünler</p></div>
          <Link href="/etsy/products" className="ln-chip shrink-0">Tümünü gör <ArrowRight className="h-4 w-4" /></Link>
        </div>
        {hasProduct ? (
          <div className="mt-5 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
            {data.products.slice(0, 5).map((product) => {
              const failed = product.status === "error";
              const uploadedProduct = product.upload_status === "uploaded";
              return (
                <Link key={product.id} href="/etsy/products" className="block">
                  <span className="ln-foto">
                    {product.images?.[0] ? <Image src={product.images[0]} alt="" fill unoptimized className="object-cover" /> : <Package className="absolute inset-0 m-auto h-9 w-9 text-stone-500" />}
                    <span className={`ln-etiket ln-b${failed ? 4 : uploadedProduct ? 3 : 2}`}>{failed ? "Hata" : uploadedProduct ? "Yüklendi" : "Bekliyor"}</span>
                  </span>
                  <span className="mt-2 line-clamp-2 text-sm font-bold text-stone-100">{product.title}</span>
                  <span className="block truncate text-xs text-stone-400">{data.stores.find((store) => store.id === product.store_id)?.name ?? "Mağaza"}</span>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="mt-5 px-5 py-9 text-center"><Package className="mx-auto h-10 w-10 text-stone-400" /><p className="mt-3 text-base font-bold text-stone-100">Henüz ürün üretilmedi</p><p className="mt-1 text-[13px] text-stone-400">Mağaza ve paket hazır olunca ilk ürün burada görünür.</p></div>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className="ln-kutu ln-ic">
          <div className="flex items-center justify-between gap-3"><div><h2 className="text-xl font-extrabold text-white">Mağaza durumu</h2><p className="mt-1 text-[13px] text-stone-400">Üretim için gerekli adımlar</p></div><Store className="h-6 w-6 text-orange-400" /></div>
          {firstStore ? (
            <div className="mt-4 space-y-3">
              <div><p className="truncate text-base font-bold text-white">{firstStore.name}</p><p className="text-[13px] text-stone-400">{firstStore.category} · {storeSelectionLabel(firstStore.sub_category, firstStore.product_types)}</p></div>
              <p className="flex flex-wrap gap-2 text-[13px] font-bold">
                <span className={`ln-blok ln-b${firstStore.payment_status === "paid" ? 3 : 2} !rounded-full px-3 py-1.5`}>Paket: {firstStore.payment_status === "paid" ? "Aktif" : "Aktivasyon bekliyor"}</span>
                <span className={`ln-blok ln-b${firstStore.automation_active ? 3 : 2} !rounded-full px-3 py-1.5`}>Otomasyon: {firstStore.automation_active ? "Açık" : "Kapalı"}</span>
              </p>
              <Link href="/etsy/stores" className="ln-chip">Mağazayı yönet <ArrowRight className="h-4 w-4" /></Link>
            </div>
          ) : (
            <div className="mt-4"><p className="text-sm text-stone-300">Bağlı mağaza bulunmuyor.</p><Link href="/etsy/stores" className="ln-chip mt-3"><Plus className="h-4 w-4" /> Mağaza ekle</Link></div>
          )}
        </section>
        <section className="ln-blok ln-b6 ln-sayi">
          <span>Siparişler</span>
          <b>{data.summary.totalOrders}</b>
          <Link href="/etsy/orders" className="ln-cta mt-4">Siparişleri gör <ArrowRight className="h-4 w-4" /></Link>
        </section>
      </div>
    </div>
  );
}

export default function EtsyDashboardPage() {
  return <EtsyReady>{(data) => <Dashboard data={data} />}</EtsyReady>;
}
