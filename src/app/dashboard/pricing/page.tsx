import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PLAN_LIST, isOnTrial, trialDaysLeft } from "@/lib/plans";
import { summarizePaidStores } from "@/lib/store-access";
import { ProPlusCard } from "@/components/pricing/pro-plus-card";
import { PlanCheckoutButton } from "@/components/pricing/plan-checkout-button";
import { Check, Zap } from "lucide-react";

export const metadata = { title: "Paketler — Lean Automation" };

export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<{ store?: string }>;
}) {
  const { store: storeId } = await searchParams;
  const session = await auth();
  const user = session?.user?.id
    ? await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { plan: true, trialEndsAt: true, lemonSqueezySubscriptionId: true },
      })
    : null;

  // Admin aktivasyonu / paket alımı mağaza (EbayAccount) seviyesinde tutulur.
  const stores = session?.user?.id
    ? await prisma.ebayAccount.findMany({
        where: { userId: session.user.id, paidUntil: { not: null } },
        select: { paidUntil: true, plan: true },
        take: 100,
      })
    : [];
  const paidStore = summarizePaidStores(stores);

  const currentPlan = paidStore.plan ?? user?.plan ?? "starter";
  const hasPaid = !!user?.lemonSqueezySubscriptionId || paidStore.hasPaidStore;
  const onTrial = !hasPaid && isOnTrial(user?.trialEndsAt ?? null);
  const daysLeft = trialDaysLeft(user?.trialEndsAt ?? null);

  return (
    <div className="max-w-6xl mx-auto py-2 sm:py-4 space-y-8 sm:space-y-10">
      {/* Header */}
      <div className="text-center space-y-3">
        <h1 className="text-2xl sm:text-3xl font-bold text-white">Planınızı Seçin</h1>
        {onTrial ? (
          <p className="text-amber-400 font-medium">
            <Zap className="inline h-4 w-4 mr-1" />
            Deneme süreniz devam ediyor — {daysLeft} gün kaldı
          </p>
        ) : (
          <p className="text-slate-400">
            Mağazanıza en uygun planı seçin. İstediğiniz zaman değiştirin.
          </p>
        )}
        <p className="text-xs text-slate-500 max-w-xl mx-auto">
          Her paket <span className="text-slate-300 font-medium">tek bir eBay mağazası</span> içindir.
          Birden fazla mağaza için her mağazaya ayrı abonelik alınır.
        </p>
      </div>

      {/* Plans */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {PLAN_LIST.map((plan) => {
          const isCurrentPlan = paidStore.hasPaidStore
            ? paidStore.plan === plan.id
            : !hasPaid && !onTrial && currentPlan === plan.id;
          const isPopular = plan.id === "growth";
          const features = [
            `${plan.productLimit.toLocaleString("tr-TR")} ürün yükleme limiti`,
            `Günlük ${plan.uploadDailyLimit.toLocaleString("tr-TR")} otomatik yükleme`,
            "Toplu ASIN yükleme + ASIN Grabber (Chrome)",
            "15 dk'ya kadar stok & fiyat takibi",
            "Otomatik repricer (hep %20 kâr)",
            "Sipariş-anı canlı doğrulama",
            "Oversell (fazla satış) koruması",
            "Sınırsız takip kodu",
            "Sipariş + ürün yöneticisi",
            "US + UK + Almanya pazarları",
            "Canlı destek",
          ];

          return (
            <div
              key={plan.id}
              className={`relative rounded-2xl border p-5 flex flex-col gap-5 transition-all ${
                isPopular
                  ? "border-violet-500 bg-violet-500/10 shadow-xl shadow-violet-500/10"
                  : "border-slate-700/60 bg-slate-800/40 hover:border-slate-600"
              }`}
            >
              {isPopular && (
                <div className="absolute -top-3.5 left-0 right-0 flex justify-center">
                  <span className="bg-violet-600 text-white text-xs font-bold px-3 py-1 rounded-full shadow-lg">
                    En Popüler
                  </span>
                </div>
              )}

              {/* Plan info */}
              <div className="space-y-1 pt-1">
                <h3 className="text-white font-bold text-base">{plan.name}</h3>
                <div className="flex items-end gap-1">
                  <span className="text-3xl font-extrabold text-white">
                    ${plan.priceMonthly}
                  </span>
                  <span className="text-slate-400 text-sm pb-1">/ay</span>
                </div>
              </div>

              {/* Features */}
              <ul className="space-y-2.5 flex-1">
                {features.map((feat) => (
                  <li key={feat} className="flex items-start gap-2 text-sm text-slate-300">
                    <Check className="h-4 w-4 text-violet-400 flex-shrink-0 mt-0.5" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>

              {/* CTA */}
              <div className="space-y-1.5">
                <PlanCheckoutButton
                  plan={plan.id}
                  storeId={storeId}
                  label="Satın Al"
                  className={`w-full py-2.5 rounded-xl text-sm font-semibold transition-all disabled:opacity-60 ${
                    isPopular
                      ? "bg-violet-600 hover:bg-violet-500 text-white"
                      : "bg-slate-700 hover:bg-slate-600 text-white"
                  }`}
                />
                {isCurrentPlan && (
                  <p className="text-center text-[10px] text-slate-500">
                    Şu anki planınız
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Pro+ yüksek hacim — ayrı kart (dropdown ile 15K / 20K) */}
      <ProPlusCard storeId={storeId} />

      {/* Trial info */}
      {!hasPaid && (
        <div className="rounded-2xl border border-violet-500/20 bg-violet-500/5 p-4 sm:p-6 text-center space-y-2">
          <Zap className="h-6 w-6 text-violet-400 mx-auto" />
          <h3 className="text-white font-semibold">7 Günlük Ücretsiz Deneme</h3>
          <p className="text-slate-400 text-sm max-w-md mx-auto">
            İlk eBay mağazanızı bağladığınızda deneme otomatik başlar. 50 ürüne kadar
            tüm özellikleri kullanabilirsiniz. Kredi kartı gerekmez.
          </p>
        </div>
      )}

      {/* Ödeme sistemi notu */}
      <p className="text-center text-slate-600 text-xs">
        Satın alma işlemi canlı destek üzerinden tamamlanır — &quot;Satın Al&quot;a tıkla,
        sohbet açılır. Her paket tek bir eBay mağazası içindir ve 1 ay geçerlidir.{" "}
        <strong className="text-slate-500">Otomatik ödeme çekilmez</strong>; yenileme yalnız senin
        onayınla yapılır.{" "}
        <a href="/terms#ucretler" className="underline">
          Ücret ve iptal koşulları
        </a>
      </p>
    </div>
  );
}
