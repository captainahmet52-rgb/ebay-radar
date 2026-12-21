import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import Image from "next/image";
import { MarketingShell, MARKETING_VIEWPORT } from "@/components/marketing/marketing-shell";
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

export const viewport = MARKETING_VIEWPORT;

interface PublicPlan extends PlanLimits {
  readonly id: string;
  readonly name: string;
  readonly priceMonthly: number;
}

/** Her pakette ortak olan özellikler bir kez, pakete özgü olanlar (limitler) kartta gösterilir. */
function splitFeatures(plans: readonly PublicPlan[], featuresOf: (plan: PublicPlan) => string[]) {
  const lists = plans.map(featuresOf);
  const shared = lists[0].filter((f) => lists.every((l) => l.includes(f)));
  return { shared, own: lists.map((l) => l.filter((f) => !shared.includes(f))) };
}

function Ticks({ items }: { items: string[] }) {
  return (
    <ul className="mk-checks">
      {items.map((feat) => (
        <li key={feat}>
          <span className="mk-tick"><Check size={14} strokeWidth={3} aria-hidden="true" /></span>
          <span>{feat}</span>
        </li>
      ))}
    </ul>
  );
}

function PlanCard({ plan, features, popular, ctaText }: { plan: PublicPlan; features: string[]; popular: boolean; ctaText: string }) {
  return (
    <li className={`mk-plan${popular ? " pop" : ""}`}>
      {popular && <span className="mk-pop">En Popüler</span>}
      <div className="mk-plan-head">
        <h3>{plan.name}</h3>
        <p className="mk-price">
          ${plan.priceMonthly}
          <span>/ay</span>
        </p>
      </div>
      <Ticks items={features} />
      <Link href="/register" className={`btn ${popular ? "btn-fill" : "btn-line"}`}>
        {ctaText}
      </Link>
    </li>
  );
}

function PlanGroup({
  plans,
  featuresOf,
  popularId,
  ctaText,
}: {
  plans: readonly PublicPlan[];
  featuresOf: (plan: PublicPlan) => string[];
  popularId: string;
  ctaText: string;
}) {
  const { shared, own } = splitFeatures(plans, featuresOf);
  return (
    <>
      <ul className="mk-plans">
        {plans.map((plan, i) => (
          <PlanCard key={plan.id} plan={plan} features={own[i]} popular={plan.id === popularId} ctaText={ctaText} />
        ))}
      </ul>
      <div className="mk-shared">
        <h3>Her pakette dahil olanlar</h3>
        <Ticks items={shared} />
      </div>
    </>
  );
}

function ProPlusRow({ title, plans }: { title: string; plans: readonly PublicPlan[] }) {
  return (
    <div className="mk-proplus">
      <div>
        <h3>{title}</h3>
        <p>Yüksek hacimli satıcılar için. Diğer paketlerin tüm özellikleri dahildir.</p>
      </div>
      <ul>
        {plans.map((plan) => (
          <li key={plan.id}>
            <div>
              <p className="mk-pp-name">{plan.name}</p>
              <p className="mk-pp-lim">
                {plan.productLimit.toLocaleString("tr-TR")} ürün · günlük{" "}
                {plan.uploadDailyLimit.toLocaleString("tr-TR")} yükleme
              </p>
            </div>
            <p className="mk-pp-price">
              ${plan.priceMonthly.toFixed(2)}
              <span> /ay</span>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function PricingPublicPage() {
  const mail = <a href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</a>;

  return (
    <MarketingShell current="/fiyatlar">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Ana Sayfa", path: "/" },
          { name: "Fiyatlar", path: "/fiyatlar" },
        ])}
      />

      <header className="mk-hero">
        <div className="wrap mk-hero-in">
          <div className="mk-hero-copy">
            <h1>Fiyatlar</h1>
            <p className="mk-lead">
              Mağazanın büyüklüğüne göre paket seç. {TRIAL_DAYS} gün ücretsiz dene; kredi kartı gerekmez.
            </p>
            <ul className="mk-trust">
              <li><Check size={16} aria-hidden="true" /> {TRIAL_DAYS} gün ücretsiz deneme</li>
              <li><Check size={16} aria-hidden="true" /> Her paket tek bir mağaza/satıcı hesabı içindir</li>
              <li><Check size={16} aria-hidden="true" /> Fiyatlar USD, aylık; istediğin zaman iptal edebilirsin</li>
            </ul>
          </div>
          <div className="mk-art">
            <Image src="/brand/ahtapot-ana.webp" width={640} height={640} alt="Mor ahtapot maskotu" priority sizes="(max-width: 819px) 180px, 300px" />
          </div>
        </div>
      </header>

      <div className="wrap mk-price-body">
        <section aria-labelledby="ebay-paketleri" className="mk-psec" data-c="sky">
          <h2 id="ebay-paketleri" className="mk-ph">eBay paketleri</h2>
          <PlanGroup plans={PLAN_LIST} featuresOf={ebayPlanFeatures} popularId="growth" ctaText={`${TRIAL_DAYS} Gün Ücretsiz Dene`} />
          <ProPlusRow title="eBay Pro+" plans={PRO_PLUS_PLANS} />
        </section>

        <section aria-labelledby="amazon-paketleri" className="mk-psec" data-c="cap">
          <h2 id="amazon-paketleri" className="mk-ph">Amazon paketleri <span className="soon">Hazırlanıyor</span></h2>
          <PlanGroup plans={AMAZON_PLAN_LIST} featuresOf={amazonPlanFeatures} popularId="growth" ctaText="Ücretsiz hesap aç" />
          <ProPlusRow title="AmazonBot Pro+" plans={AMAZON_PRO_PLUS_PLANS} />
        </section>

        <section aria-labelledby="etsy-paketleri" className="mk-psec" data-c="rose">
          <h2 id="etsy-paketleri" className="mk-ph">Etsy paketleri</h2>
          <p className="mk-psub">Mağaza başına 30 gün. Ödeme canlı destek üzerinden doğrulanır; Etsy için ücretsiz deneme bulunmaz.</p>
          <ul className="mk-eplans">
            {ETSY_PLAN_LIST.map((plan) => (
              <li key={plan.id} className="mk-plan">
                <div className="mk-plan-head">
                  <h3>{plan.name}</h3>
                  <p className="mk-price">${plan.priceUsd.toFixed(2)}<span>/ 30 gün</span></p>
                </div>
                <p className="mk-elim">{plan.productLimit} ürün taslağı · {plan.intervalHours} saatte bir üretim</p>
                <p className="mk-esub">SEO başlık, açıklama, 13 etiket ve ürün başına 5 görsel</p>
              </li>
            ))}
          </ul>
          <p className="mk-psub">Ürün başına 10 görsel seçeneği <strong>+${ETSY_EXTRA_IMAGES_USD.toFixed(2)} / 30 gün</strong>. Fotoğraftan ürünler aynı paket hakkını kullanır. Satın alma için {mail}.</p>
        </section>

        <section aria-labelledby="notlar" className="mk-notes">
          <h2 id="notlar">Bilmen gerekenler</h2>
          <ul>
            <li>
              <strong>{TRIAL_DAYS} gün ücretsiz deneme:</strong> ilk mağazanı
              bağladığında başlar, 50 ürüne kadar tüm özellikler açıktır.
            </li>
            <li>Her paket tek bir mağaza/satıcı hesabı içindir; birden fazla hesap için her hesaba ayrı paket alınır.</li>
            <li>Fiyatlar USD ve aylıktır; istediğin zaman iptal edebilirsin. Ayrıntılar için{" "}
              <Link href="/terms#abonelik-iptal">Kullanım Şartları</Link>.
            </li>
            <li>Shopify paketleri ve Etsy aktivasyonu için bize yaz: {mail}</li>
            <li>Sorular ve destek için: {mail}</li>
          </ul>
        </section>

        <div className="mk-endcta">
          <Link href="/register" className="btn btn-fill">
            {TRIAL_DAYS} Gün Ücretsiz Dene <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </MarketingShell>
  );
}
