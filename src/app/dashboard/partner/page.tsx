"use client";

// Partner Paneli → Özet: uyarılar, bakiye kutuları, referans linki, müşteri indirimi, kazanç dökümü.
import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Copy, UserPlus } from "lucide-react";
import type { PartnerSummary } from "@/lib/partner/summary";
import { CARD, GHOST_BTN, GRADIENT_BTN, usd } from "./_components/ui";
import { Chip, Empty, ErrorBox, KIND_LABEL, Loading, PAYOUT_STATUS_LABEL, Tile } from "./_components/core-parts";
import { fmtDate, sendJson, usePartnerApi } from "./_components/use-partner-api";

const DISCOUNTS = [0, 5, 10] as const;

function Alerts({ alerts }: { alerts: PartnerSummary["alerts"] }) {
  if (alerts.overdue.length === 0 && alerts.noStore.length === 0) return null;
  return (
    <div className="space-y-2">
      {alerts.overdue.map((a) => (
        <div key={`${a.customer}-${a.storeLabel}`} className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-300 mt-0.5 shrink-0" />
          <span>
            <b>{a.customer}</b> müşterinin <b>{a.storeLabel}</b> mağazasının ödemesi gecikti ({a.daysLate} gün). Yenilemesi için ona yazabilirsin.
          </span>
        </div>
      ))}
      {alerts.noStore.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm flex items-start gap-2">
          <UserPlus className="w-4 h-4 text-amber-300 mt-0.5 shrink-0" />
          <span>
            {alerts.noStore.length} müşteri kayıt oldu ama henüz eBay mağazası bağlamadı:{" "}
            {alerts.noStore.slice(0, 5).map((n) => n.customer).join(", ")}
            {alerts.noStore.length > 5 ? "…" : ""}. Onlara kurulum için yardım et.
          </span>
        </div>
      )}
    </div>
  );
}

function ReferralCard({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* panoya yazılamadı: kullanıcı kutudan elle kopyalar */
    }
  }
  return (
    <div className={`${CARD} space-y-2`}>
      <p className="font-bold text-sm">Referans linkin</p>
      <div className="flex gap-2">
        <input readOnly value={link} onFocus={(e) => e.target.select()} className="flex-1 min-w-0 rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-mono" />
        <button onClick={copy} className={GRADIENT_BTN}>
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? "Kopyalandı" : "Kopyala"}
        </button>
      </div>
      <p className="text-xs text-slate-500">Bu linkle kayıt olan herkes senin müşterin olur.</p>
    </div>
  );
}

function DiscountCard({ current, onSaved }: { current: number; onSaved: () => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function choose(pct: number) {
    setBusy(pct);
    setError(null);
    const r = await sendJson("/api/partner/settings", "PATCH", { discountPct: pct });
    setBusy(null);
    if (r.ok) onSaved();
    else setError(r.error ?? "Kaydedilemedi");
  }
  return (
    <div className={`${CARD} space-y-2`}>
      <p className="font-bold text-sm">Müşterine indirim</p>
      <div className="flex gap-2">
        {DISCOUNTS.map((pct) => (
          <button
            key={pct}
            onClick={() => choose(pct)}
            disabled={busy !== null}
            className={pct === current ? GRADIENT_BTN : GHOST_BTN}
            aria-pressed={pct === current}
          >
            {pct === 0 ? "İndirim yok" : `%${pct}`}
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-500">
        İndirim müşteriye gider, senin komisyon oranın değişmez. Ödeme alınırken admin uygular.
      </p>
      {error && <p className="text-xs text-rose-300">{error}</p>}
    </div>
  );
}

function RecentLists({ s }: { s: PartnerSummary }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className={CARD}>
        <p className="font-bold text-sm mb-2">Son komisyonlar</p>
        {s.recentCommissions.length === 0 ? (
          <Empty>Henüz komisyon yok. Müşterin ödeme yapınca burada görünür.</Empty>
        ) : (
          <ul className="divide-y divide-slate-800 text-sm">
            {s.recentCommissions.map((c) => (
              <li key={c.id} className="py-2 flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-slate-300">
                  {c.customer} · {KIND_LABEL[c.kind] ?? c.kind}
                  <span className="block text-[11px] text-slate-500">{fmtDate(c.createdAt)}</span>
                </span>
                <span className="font-bold text-emerald-400 shrink-0">+{usd(c.commissionUsd)}</span>
              </li>
            ))}
          </ul>
        )}
        <Link href="/dashboard/partner/komisyonlar" className="text-xs text-fuchsia-300 hover:underline mt-2 inline-block">Hepsini gör</Link>
      </div>
      <div className={CARD}>
        <p className="font-bold text-sm mb-2">Son çekimler</p>
        {s.recentPayouts.length === 0 ? (
          <Empty>Henüz çekim talebin yok.</Empty>
        ) : (
          <ul className="divide-y divide-slate-800 text-sm">
            {s.recentPayouts.map((p) => (
              <li key={p.id} className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-300">
                  {usd(p.amountUsd)}
                  <span className="block text-[11px] text-slate-500">{fmtDate(p.requestedAt)}</span>
                </span>
                <Chip label={PAYOUT_STATUS_LABEL[p.status] ?? p.status} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function PartnerSummaryPage() {
  const { data: s, error, loading, reload } = usePartnerApi<PartnerSummary>("/api/partner/summary");
  if (loading && !s) return <Loading />;
  if (error || !s) return <ErrorBox message={error ?? "Veri alınamadı"} onRetry={reload} />;

  return (
    <div className="space-y-5">
      <Alerts alerts={s.alerts} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Çekilebilir bakiye" value={usd(s.balance.availableUsd)} tone="text-emerald-400" hint={s.balance.pendingUsd > 0 ? `${usd(s.balance.pendingUsd)} çekim bekliyor` : undefined} />
        <Tile label="Bu ay kazanç" value={usd(s.balance.earnedThisMonthUsd)} />
        <Tile label="Aktif müşteri" value={`${s.activeCustomers} / ${s.totalCustomers}`} hint="ödeyen / toplam getirdiğin" />
        <Tile label="Toplam kazanç" value={usd(s.balance.totalEarnedUsd)} hint={`${usd(s.balance.paidTotalUsd)} ödendi`} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <ReferralCard link={s.link} />
        <DiscountCard current={s.discountPct} onSaved={reload} />
      </div>
      <div className={`${CARD} space-y-2`}>
        <p className="font-bold text-sm">Kazanç dökümü</p>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-lg bg-slate-800/60 p-3">
            <p className="text-xs text-slate-400">İlk ödemelerden</p>
            <p className="font-bold">{usd(s.breakdown.firstUsd)}</p>
          </div>
          <div className="rounded-lg bg-slate-800/60 p-3">
            <p className="text-xs text-slate-400">Yenilemelerden</p>
            <p className="font-bold">{usd(s.breakdown.renewalUsd)}</p>
          </div>
        </div>
        <p className="text-xs text-slate-500">Komisyon oranın %{s.ratePct}. Müşteri her ödeme yaptığında kazanırsın.</p>
      </div>
      <RecentLists s={s} />
    </div>
  );
}
