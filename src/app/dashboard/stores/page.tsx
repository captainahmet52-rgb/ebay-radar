"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Store, Plus, Power, Trash2, Upload, Crown, AlertCircle, Clock, Snowflake, Unplug,
} from "lucide-react";
import { storeAccessState, trialDaysLeft, STORE_TRIAL_PRODUCT_LIMIT } from "@/lib/store-access";
import { fetcher } from "@/lib/fetcher";
import { storeName } from "@/lib/store-name";
import { isMarketplaceDisabled, MARKETPLACE_DISABLED_MESSAGE } from "@/lib/ebay-markets";
import { recommendationLineTr } from "@/lib/ebay/upload-plan";
import { StoreExtras, type StoreExtrasAccount } from "./store-extras";

interface EbayAccountMeta extends Omit<StoreExtrasAccount, "isActive"> {
  id: string;
  ebayUserId: string;
  ebayUsername?: string | null;
  marketplace: string;
  isActive: boolean;
  activatedAt: string | null;
  trialEndsAt: string | null;
  paidUntil: string | null;
  createdAt: string;
  // eBay satış limiti + önerilen günlük yükleme (limitler okunmadıysa null)
  sellingLimitQty: number | null;
  sellingLimitAmount: number | null;
  sellingLimitCurrency: string | null;
  recommendedDailyUpload: number | null;
  dailyUploadLimit: number | null;
  // eBay bağlantısı koptu (refresh token ölü) → yeniden bağlanmadan yükleme/yayın durur
  needsReauth: boolean;
  reauthSince: string | null;
}

function stateOf(a: EbayAccountMeta) {
  return storeAccessState({
    trialEndsAt: a.trialEndsAt ? new Date(a.trialEndsAt) : null,
    paidUntil: a.paidUntil ? new Date(a.paidUntil) : null,
  });
}

interface AccountsResponse {
  data: EbayAccountMeta[];
  meta: { storeLimit: number; activeCount: number; plan: string | null };
}

function marketLabel(marketplace: string): string {
  const map: Record<string, string> = {
    EBAY_US: "🇺🇸 ABD", EBAY_GB: "🇬🇧 İngiltere", EBAY_DE: "🇩🇪 Almanya", EBAY_AU: "🇦🇺 Avustralya",
  };
  return map[marketplace] ?? marketplace.replace("EBAY_", "");
}

export default function StoresPage() {
  const router = useRouter();
  const { data, mutate, isLoading } = useSWR<AccountsResponse>("/api/ebay/accounts", fetcher);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  // Kapalı pazar (DE) hesabıyla bağlanmaya çalışılırsa callback buraya hata ile döner
  const [marketClosed, setMarketClosed] = useState(false);
  useEffect(() => {
    setMarketClosed(new URLSearchParams(window.location.search).get("error") === "marketplace_disabled");
  }, []);

  const accounts = data?.data ?? [];
  const counts = accounts.reduce(
    (acc, a) => {
      acc[stateOf(a)]++;
      return acc;
    },
    { active: 0, trial: 0, frozen: 0 } as Record<"active" | "trial" | "frozen", number>
  );

  async function connectStore() {
    setConnecting(true);
    try {
      const res = await fetch("/api/ebay/connect");
      const j = await res.json();
      if (j.url) window.location.href = j.url;
      else throw new Error();
    } catch {
      alert("eBay bağlantısı başlatılamadı. Tekrar dene.");
      setConnecting(false);
    }
  }

  // PAKET = MAĞAZA: her mağaza kendi aboneliğini alır. "Paket Al" → o mağaza
  // bağlamıyla (?store=) paketler sayfasına gider; satın alma canlı destek
  // üzerinden manuel yürür (ödeme sağlayıcısı yok), aktivasyonu admin yapar.
  function goToCheckout(id: string) {
    router.push(`/dashboard/pricing?store=${id}`);
  }

  async function deactivate(id: string) {
    if (!confirm("Bu mağazayı pasifleştirmek istediğine emin misin? Otomasyon durur.")) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/ebay/accounts/${id}/activate`, { method: "DELETE" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        alert(j.error ?? "Pasifleştirme başarısız.");
        return;
      }
      mutate();
    } catch {
      alert("Pasifleştirme başarısız.");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(id: string) {
    if (!confirm("Bu mağazayı tamamen kaldırmak istediğine emin misin? Bağlı ürünler de silinir.")) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/ebay/accounts/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        alert(j.error ?? "Kaldırma başarısız.");
        return;
      }
      mutate();
    } catch {
      alert("Kaldırma başarısız.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="ln-page ln-genis">
      {/* Başlık */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
        <div className="ln-bas">
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Store className="h-6 w-6 text-violet-400" /> Mağazalarım
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            eBay mağazalarını bağla, aktifleştir ve yönet.
          </p>
        </div>
        <Button onClick={connectStore} loading={connecting} className="w-full sm:w-auto min-h-11 sm:min-h-0">
          <Plus className="h-4 w-4" /> Mağaza Ekle
        </Button>
      </div>

      {marketClosed && (
        <Card className="p-4 flex items-start gap-2 text-sm text-amber-300 border-amber-500/30">
          <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
          <span>{MARKETPLACE_DISABLED_MESSAGE}. Bu eBay hesabı Almanya pazarına kayıtlı olduğu için bağlanamadı.</span>
        </Card>
      )}

      {/* Durum özeti */}
      <div className="ln-bloklar">
        <Card className="ln-renk ln-z3">Aktif<p className="ln-buyuk">{counts.active}</p></Card>
        <Card className="ln-renk ln-z5">Deneme<p className="ln-buyuk">{counts.trial}</p></Card>
        <Card className="ln-renk ln-z4">Donduruldu<p className="ln-buyuk">{counts.frozen}</p></Card>
        <Link href="/dashboard/pricing" className="ln-renk ln-z2 flex items-center justify-center gap-2 min-h-16">
          <Crown className="h-5 w-5" /> Paketler
        </Link>
      </div>

      {/* Mağaza listesi */}
      {isLoading ? (
        <p className="text-slate-400 text-sm">Yükleniyor…</p>
      ) : accounts.length === 0 ? (
        <Card className="p-6 sm:p-10 text-center">
          <Store className="h-10 w-10 text-slate-600 mx-auto mb-3" />
          <p className="text-slate-300 font-medium">Henüz mağaza yok</p>
          <p className="text-sm text-slate-500 mt-1 mb-4">eBay mağazanı bağlayarak başla.</p>
          <Button onClick={connectStore} loading={connecting}>
            <Plus className="h-4 w-4" /> İlk Mağazanı Ekle
          </Button>
        </Card>
      ) : (
        <div className="ln-store-grid">
          {accounts.map((a) => (
            <motion.div key={a.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
              <Card className="ln-store-card">
                {(() => {
                  const state = stateOf(a);
                  const daysLeft = trialDaysLeft(a.trialEndsAt ? new Date(a.trialEndsAt) : null);
                  return (
                    <>
                      <div className={`ln-dkimlik ${a.needsReauth || state === "frozen" ? "ln-z4" : state === "trial" ? "ln-z5" : "ln-z1"}`}>
                        <span className="ln-avatar" aria-hidden="true">{storeName(a).slice(0, 1)}</span>
                        <div className="ln-dkimlik-ad">
                          <p>{storeName(a)}</p>
                          <p className="text-sm font-semibold">{marketLabel(a.marketplace)}</p>
                        </div>
                        {a.needsReauth ? (
                          <span className="ln-durum"><Unplug className="h-3.5 w-3.5" /> Bağlantı koptu</span>
                        ) : state === "active" ? (
                          <span className="ln-durum">Aktif</span>
                        ) : state === "trial" ? (
                          <span className="ln-durum"><Clock className="h-3.5 w-3.5" /> Deneme — {daysLeft} gün</span>
                        ) : (
                          <span className="ln-durum"><Snowflake className="h-3.5 w-3.5" /> Donduruldu</span>
                        )}
                      </div>

                      <div className="ln-store-body">
                      <dl className="ln-gercekler">
                        <div><dt>Adet limiti</dt><dd>{a.sellingLimitQty?.toLocaleString("tr-TR") ?? "—"}</dd></div>
                        <div>
                          <dt>Tutar limiti</dt>
                          <dd>{a.sellingLimitAmount === null || a.sellingLimitAmount === undefined ? "—" : `${a.sellingLimitAmount.toLocaleString("tr-TR")} ${a.sellingLimitCurrency ?? ""}`}</dd>
                        </div>
                        <div><dt>Günlük yükleme</dt><dd>{a.dailyUploadLimit ?? a.recommendedDailyUpload ?? "—"}</dd></div>
                        {a.paidUntil && (
                          <div><dt>Paket bitişi</dt><dd>{new Date(a.paidUntil).toLocaleDateString("tr-TR")}</dd></div>
                        )}
                      </dl>

                      {a.needsReauth && (
                        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 space-y-2">
                          <p className="text-xs text-red-200">
                            Bu mağazanın eBay bağlantısı koptu. Yeni ilanlar gönderilemiyor; yeniden bağlayınca bekleyen ilanlar otomatik yayına döner.
                          </p>
                          <Button size="sm" className="w-full sm:w-auto min-h-10 sm:min-h-0 bg-red-600 hover:bg-red-500" onClick={connectStore} loading={connecting}>
                            <Unplug className="h-3.5 w-3.5" /> Bağlantı koptu — yeniden bağla
                          </Button>
                        </div>
                      )}

                      {isMarketplaceDisabled(a.marketplace) ? (
                        <p className="text-xs text-amber-300/90">{MARKETPLACE_DISABLED_MESSAGE}.</p>
                      ) : (
                        recommendationLineTr(a) && (
                          <p className="text-xs text-violet-300/90">
                            {recommendationLineTr(a)}
                            {a.dailyUploadLimit !== null && ` — elle ayarlandı: günde ${a.dailyUploadLimit}`}
                          </p>
                        )
                      )}

                      {state === "trial" && (
                        <p className="text-xs text-blue-300/80">
                          Ücretsiz deneme: bu mağazaya {STORE_TRIAL_PRODUCT_LIMIT} ürün yükleyebilirsin.
                        </p>
                      )}
                      {state === "frozen" && (
                        <p className="text-xs text-red-300/80">
                          Ücretsiz sürüm bitti. Devam etmek için paket satın al.
                        </p>
                      )}

                      <StoreExtras
                        account={a}
                        onChanged={() => mutate()}
                        onReconnect={connectStore}
                      />

                      <div className="flex flex-wrap gap-2 pt-1">
                        {state === "frozen" ? (
                          <Button size="sm" className="min-h-10 sm:min-h-0" onClick={() => goToCheckout(a.id)}>
                            <Crown className="h-3.5 w-3.5" /> Paket Al
                          </Button>
                        ) : (
                          <>
                            <Link href="/dashboard/products">
                              <Button size="sm" className="min-h-10 sm:min-h-0">
                                <Upload className="h-3.5 w-3.5" /> Ürün Yükle
                              </Button>
                            </Link>
                            <Button size="sm" variant="ghost" className="min-h-10 sm:min-h-0" onClick={() => deactivate(a.id)} loading={busyId === a.id}>
                              <Power className="h-3.5 w-3.5" /> Pasifleştir
                            </Button>
                          </>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => remove(a.id)} loading={busyId === a.id}
                          className="min-h-10 sm:min-h-0 text-red-400 hover:bg-red-500/10 ml-auto">
                          <Trash2 className="h-3.5 w-3.5" /> Kaldır
                        </Button>
                      </div>
                      </div>
                    </>
                  );
                })()}
              </Card>
            </motion.div>
          ))}
        </div>
      )}

      {/* Bilgi notu */}
      <Card className="p-4 flex items-start gap-2 text-xs text-slate-400">
        <AlertCircle className="h-4 w-4 text-slate-500 flex-shrink-0 mt-0.5" />
        <span>
          Sadece <span className="text-white font-medium">aktif</span> mağazalara ürün yüklenir ve otomatik
          listeleme çalışır. Pasif mağazalar bağlı kalır ama otomasyona dahil olmaz. Daha fazla aktif
          mağaza için paketini yükselt.
        </span>
      </Card>
    </div>
  );
}
