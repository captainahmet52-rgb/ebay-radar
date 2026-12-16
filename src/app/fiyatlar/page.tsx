import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { JsonLd } from "@/components/structured-data";
import { AMAZON_PLAN_LIST, AMAZON_PRO_PLUS_PLANS, PLAN_LIST, PRO_PLUS_PLANS, TRIAL_DAYS } from "@/lib/plans";
import { amazonPlanFeatures, ebayPlanFeatures, type PlanLimits } from "@/lib/plan-features";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/seo";
import { LEGAL } from "@/lib/site";
import { ETSY_PLAN_LIST, ETSY_EXTRA_IMAGES_USD } from "@/lib/etsy/plans";

export const metadata: Metadata = buildPageMetadata({
  path: "/fiyatlar",
  title: "Fiyatlar — Lean Automation",
  description:
    "Lean Automation eBay, Amazon ve Etsy paketleri: mağaza başına USD fiyatlar, ürün limitleri ve Etsy 5/10 görsel seçenekleri.",
});

interface PublicPlan extends PlanLimits {
  readonly id: string;
  readonly name: string;
  readonly priceMonthly: number;
}

function PlanCard({
  plan,
  features,
  popular,
}: {
  plan: PublicPlan;
  features: string[];
  popular: boolean;
}) {
  return (
    <div
      className="relative rounded-2xl p-5 flex flex-col gap-5"
      style={{
        border: popular ? "1px solid #7c3aed" : "1px solid rgba(255,255,255,0.1)",
        background: popular ? "rgba(124,58,237,0.1)" : "rgba(255,255,255,0.025)",
        boxShadow: popular ? "0 20px 40px -20px rgba(124,58,237,0.45)" : undefined,
      }}
    >
      {popular && (
        <div className="absolute -top-3.5 left-0 right-0 flex justify-center">
          <span className="bg-violet-600 text-white text-xs font-bold px-3 py-1 rounded-full shadow-lg">
            En Popüler
          </span>
        </div>
      )}
      <div className="space-y-1 pt-1">
        <h3 className="text-white font-bold text-base">{plan.name}</h3>
        <div className="flex items-end gap-1">
          <span className="text-3xl font-extrabold text-white">${plan.priceMonthly}</span>
          <span className="text-slate-400 text-sm pb-1">/ay</span>
        </div>
        <p className="text-xs text-slate-500">
          {plan.productLimit.toLocaleString("tr-TR")} ürün · günlük{" "}
          {plan.uploadDailyLimit.toLocaleString("tr-TR")} yükleme
        </p>
      </div>
      <ul className="space-y-2.5 flex-1">
        {features.map((feat) => (
          <li key={feat} className="flex items-start gap-2 text-sm text-slate-300">
            <Check className="h-4 w-4 text-violet-400 flex-shrink-0 mt-0.5" />
            <span>{feat}</span>
          </li>
        ))}
      </ul>
      <Link
        href="/register"
        className={`w-full text-center py-2.5 rounded-xl text-sm font-semibold transition-all ${
          popular ? "bg-violet-600 hover:bg-violet-500 text-white" : "bg-white/10 hover:bg-white/15 text-white"
        }`}
      >
        {TRIAL_DAYS} Gün Ücretsiz Dene
      </Link>
    </div>
  );
}

function ProPlusRow({ title, plans }: { title: string; plans: readonly PublicPlan[] }) {
  return (
    <div
      className="rounded-2xl p-5 md:p-6"
      style={{ border: "1px solid rgba(124,58,237,0.4)", background: "rgba(124,58,237,0.06)" }}
    >
      <h3 className="text-white font-bold text-lg">{title}</h3>
      <p className="text-slate-400 text-sm mt-1">Yüksek hacimli satıcılar için. Diğer paketlerin tüm özellikleri dahildir.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {plans.map((plan) => (
          <div
            key={plan.id}
            className="rounded-xl p-4 flex items-center justify-between gap-4"
            style={{ border: "1px solid rgba(255,255,255,0.1)", background: "rgba(255,255,255,0.025)" }}
          >
            <div>
              <p className="text-white font-semibold text-sm">{plan.name}</p>
              <p className="text-xs text-slate-500 mt-0.5">
                {plan.productLimit.toLocaleString("tr-TR")} ürün · günlük{" "}
                {plan.uploadDailyLimit.toLocaleString("tr-TR")} yükleme
              </p>
            </div>
            <p className="text-white font-extrabold text-xl whitespace-nowrap">
              ${plan.priceMonthly.toFixed(2)}
              <span className="text-slate-400 text-xs font-normal"> /ay</span>
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function PricingPublicPage() {
  const mail = (
    <a href={`mailto:${LEGAL.supportEmail}`} className="text-violet-300 hover:text-white underline">
      {LEGAL.supportEmail}
    </a>
  );

  return (
    <div className="min-h-screen text-white overflow-x-hidden" style={{ background: "#050508" }}>
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Ana Sayfa", path: "/" },
          { name: "Fiyatlar", path: "/fiyatlar" },
        ])}
      />

      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden>
        <div
          className="absolute -top-32 left-1/2 -translate-x-1/2 w-[110vw] h-[75vh]"
          style={{ background: "radial-gradient(ellipse at top, rgba(88,28,220,0.35) 0%, rgba(60,20,180,0.1) 45%, transparent 72%)" }}
        />
        <div
          className="absolute bottom-0 right-0 w-[45vw] h-[40vh]"
          style={{ background: "radial-gradient(ellipse at bottom right, rgba(124,58,237,0.1), transparent 70%)" }}
        />
      </div>

      <SiteHeader />

      <main className="relative z-10 max-w-6xl mx-auto px-6 pt-12 md:pt-16 pb-16 space-y-14">
        <header className="text-center space-y-4">
          <h1
            className="font-display display-wide font-extrabold leading-[1.08] text-[clamp(1.9rem,6vw,3rem)]"
            style={{ textWrap: "balance" }}
          >
            Fiyatlar
          </h1>
          <p className="text-slate-300 text-base md:text-lg max-w-2xl mx-auto">
            Mağazanın büyüklüğüne göre paket seç. {TRIAL_DAYS} gün ücretsiz dene; kredi kartı gerekmez.
          </p>
          <ul className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-xs text-slate-400">
            <li>{TRIAL_DAYS} gün ücretsiz deneme</li>
            <li>Her paket tek bir mağaza/satıcı hesabı içindir</li>
            <li>Fiyatlar USD, aylık; istediğin zaman iptal edebilirsin</li>
          </ul>
        </header>

        <section aria-labelledby="ebay-paketleri" className="space-y-6">
          <h2 id="ebay-paketleri" className="text-2xl font-bold">eBay paketleri</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-3">
            {PLAN_LIST.map((plan) => (
              <PlanCard key={plan.id} plan={plan} features={ebayPlanFeatures(plan)} popular={plan.id === "growth"} />
            ))}
          </div>
          <ProPlusRow title="eBay Pro+" plans={PRO_PLUS_PLANS} />
        </section>

        <section aria-labelledby="amazon-paketleri" className="space-y-6">
          <h2 id="amazon-paketleri" className="text-2xl font-bold">Amazon paketleri</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-3">
            {AMAZON_PLAN_LIST.map((plan) => (
              <PlanCard key={plan.id} plan={plan} features={amazonPlanFeatures(plan)} popular={plan.id === "growth"} />
            ))}
          </div>
          <ProPlusRow title="AmazonBot Pro+" plans={AMAZON_PRO_PLUS_PLANS} />
        </section>

        <section aria-labelledby="etsy-paketleri" className="space-y-5">
          <div><h2 id="etsy-paketleri" className="text-2xl font-bold">Etsy paketleri</h2><p className="mt-2 text-sm text-slate-400">Mağaza başına 30 gün. Ödeme canlı destek üzerinden doğrulanır; Etsy için ücretsiz deneme bulunmaz.</p></div>
          <div className="grid gap-4 md:grid-cols-3">
            {ETSY_PLAN_LIST.map((plan) => <div key={plan.id} className="rounded-2xl border border-orange-400/25 bg-orange-400/5 p-5">
              <h3 className="text-lg font-bold">{plan.name}</h3>
              <p className="mt-2 text-3xl font-extrabold text-orange-300">${plan.priceUsd.toFixed(2)}<span className="ml-1 text-sm font-normal text-slate-400">/ 30 gün</span></p>
              <p className="mt-4 text-sm text-slate-200">{plan.productLimit} ürün taslağı · {plan.intervalHours} saatte bir üretim</p>
              <p className="mt-1 text-sm text-slate-400">SEO başlık, açıklama, 13 etiket ve ürün başına 5 görsel</p>
            </div>)}
          </div>
          <p className="text-sm text-slate-300">Ürün başına 10 görsel seçeneği <strong>+${ETSY_EXTRA_IMAGES_USD.toFixed(2)} / 30 gün</strong>. Fotoğraftan ürünler aynı paket hakkını kullanır. Satın alma için {mail}.</p>
        </section>

        <section
          aria-labelledby="notlar"
          className="rounded-2xl p-6 md:p-8 space-y-3 text-sm text-slate-300"
          style={{ border: "1px solid rgba(124,58,237,0.25)", background: "rgba(124,58,237,0.05)" }}
        >
          <h2 id="notlar" className="text-white font-semibold text-lg">Bilmen gerekenler</h2>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>
              <strong className="text-white">{TRIAL_DAYS} gün ücretsiz deneme:</strong> ilk mağazanı
              bağladığında başlar, 50 ürüne kadar tüm özellikler açıktır.
            </li>
            <li>Her paket tek bir mağaza/satıcı hesabı içindir; birden fazla hesap için her hesaba ayrı paket alınır.</li>
            <li>Fiyatlar USD ve aylıktır; istediğin zaman iptal edebilirsin. Ayrıntılar için{" "}
              <Link href="/terms#abonelik-iptal" className="text-violet-300 hover:text-white underline">Kullanım Şartları</Link>.
            </li>
            <li>Shopify paketleri ve Etsy aktivasyonu için bize yaz: {mail}</li>
            <li>Sorular ve destek için: {mail}</li>
          </ul>
        </section>

        <div className="text-center">
          <Link
            href="/register"
            className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl font-bold text-white text-[15px] transition-transform hover:scale-[1.03]"
            style={{ background: "#7c3aed", boxShadow: "0 14px 40px rgba(124,58,237,0.45)" }}
          >
            {TRIAL_DAYS} Gün Ücretsiz Dene <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
