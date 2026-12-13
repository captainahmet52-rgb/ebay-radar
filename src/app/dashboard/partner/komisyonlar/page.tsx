"use client";

// Partner Paneli → Komisyonlar: bakiye, ödeme bilgisi, çekim talebi, geçmiş.
import { useEffect, useState } from "react";
import type { PartnerBalance } from "@/lib/partner/commission";
import type { CommissionView, PayoutView } from "@/lib/partner/lists";
import { CARD, GRADIENT_BTN, INPUT, usd } from "../_components/ui";
import { Chip, COMMISSION_STATUS_LABEL, Empty, ErrorBox, KIND_LABEL, Loading, PAYOUT_STATUS_LABEL, Tile } from "../_components/core-parts";
import { fmtDate, sendJson, usePartnerApi } from "../_components/use-partner-api";

const MIN_PAYOUT_USD = 50;

interface CommissionsData { commissions: CommissionView[]; balance: PartnerBalance; ratePct: number }
interface PayoutsData { payouts: PayoutView[] }
interface SettingsData { payoutInfo: string }

function BalanceBreakdown({ b }: { b: PartnerBalance }) {
  const rows: [string, string, string?][] = [
    ["Toplam kazandığın komisyon", usd(b.totalEarnedUsd)],
    ["− Sana ödenenler", usd(b.paidTotalUsd)],
    ["− Çekim talebinde bekleyen", usd(b.pendingUsd)],
    ["= Şu an çekebileceğin", usd(b.availableUsd), "text-emerald-400 font-bold"],
  ];
  return (
    <div className={`${CARD} space-y-1`}>
      <p className="font-bold text-sm mb-1">Bakiyen nasıl oluştu</p>
      {rows.map(([label, value, tone]) => (
        <div key={label} className="flex justify-between text-sm">
          <span className="text-slate-400">{label}</span>
          <span className={tone ?? "text-slate-200"}>{value}</span>
        </div>
      ))}
    </div>
  );
}

function PayoutInfoForm() {
  const { data, loading, reload } = usePartnerApi<SettingsData>("/api/partner/settings");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (data) setValue(data.payoutInfo);
  }, [data]);

  async function save() {
    setBusy(true);
    const r = await sendJson("/api/partner/settings", "PATCH", { payoutInfo: value });
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: "Kaydedildi" } : { ok: false, text: r.error ?? "Kaydedilemedi" });
    if (r.ok) reload();
  }

  return (
    <div className={`${CARD} space-y-2`}>
      <p className="font-bold text-sm">Ödeme bilgileri</p>
      <textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        maxLength={200}
        rows={3}
        disabled={loading}
        placeholder={"Ad Soyad\nTR00 0000 0000 0000 0000 0000 00"}
        className={`${INPUT} font-mono resize-none`}
      />
      <div className="flex items-center gap-3">
        <button onClick={save} disabled={busy || loading} className={GRADIENT_BTN}>{busy ? "Kaydediliyor…" : "Kaydet"}</button>
        {msg && <span className={`text-xs ${msg.ok ? "text-emerald-400" : "text-rose-300"}`}>{msg.text}</span>}
      </div>
      <p className="text-xs text-slate-500">Çekimin bu IBAN ve ada yapılır. Yalnız sen ve yönetici görür.</p>
    </div>
  );
}

function PayoutRequestCard({ b, hasOpen, onDone }: { b: PartnerBalance; hasOpen: boolean; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const canRequest = !hasOpen && b.availableUsd >= MIN_PAYOUT_USD;

  async function request() {
    setBusy(true);
    const r = await sendJson("/api/partner/payouts", "POST", { note: note.trim() || undefined });
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: "Talebin alındı. 2 iş günü içinde ödenir." } : { ok: false, text: r.error ?? "Talep açılamadı" });
    if (r.ok) {
      setNote("");
      onDone();
    }
  }

  return (
    <div className={`${CARD} space-y-2`}>
      <p className="font-bold text-sm">Çekim talebi</p>
      <p className="text-xs text-slate-400">
        En az ${MIN_PAYOUT_USD} bakiye gerekir. 2 haftada bir talep açabilirsin. Talepler 2 iş günü içinde elle ödenir.
      </p>
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Not (isteğe bağlı)" className={INPUT} />
      <div className="flex items-center gap-3 flex-wrap">
        <button onClick={request} disabled={busy || !canRequest} className={GRADIENT_BTN}>
          {busy ? "Gönderiliyor…" : `${usd(b.availableUsd)} çekim talep et`}
        </button>
        {hasOpen && <span className="text-xs text-amber-300">Bekleyen bir talebin var.</span>}
        {!hasOpen && b.availableUsd < MIN_PAYOUT_USD && <span className="text-xs text-slate-500">Henüz ${MIN_PAYOUT_USD} değil.</span>}
        {msg && <span className={`text-xs ${msg.ok ? "text-emerald-400" : "text-rose-300"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}

function CommissionTable({ rows }: { rows: CommissionView[] }) {
  if (rows.length === 0) return <Empty>Henüz komisyon yok.</Empty>;
  const label = (c: CommissionView) => (c.status === "earned" && c.inPayout ? "Bekliyor" : COMMISSION_STATUS_LABEL[c.status] ?? c.status);
  return (
    <>
      <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full text-sm">
          <thead className="bg-slate-900/60 text-slate-400 text-left text-xs">
            <tr>{["Tarih", "Müşteri", "Tür", "Ödeme", "Komisyon", "Durum"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {rows.map((c) => (
              <tr key={c.id}>
                <td className="px-3 py-2 text-slate-400">{fmtDate(c.createdAt)}</td>
                <td className="px-3 py-2">{c.customer}{c.storeLabel && <span className="text-slate-500"> · {c.storeLabel}</span>}</td>
                <td className="px-3 py-2">{KIND_LABEL[c.kind] ?? c.kind}</td>
                <td className="px-3 py-2">{usd(c.paymentUsd)}</td>
                <td className="px-3 py-2 font-bold text-emerald-400">{usd(c.commissionUsd)} <span className="text-[11px] text-slate-500 font-normal">%{c.ratePct}</span></td>
                <td className="px-3 py-2"><Chip label={label(c)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="md:hidden space-y-2">
        {rows.map((c) => (
          <div key={c.id} className={`${CARD} text-sm space-y-1`}>
            <div className="flex justify-between gap-2">
              <span className="font-semibold truncate">{c.customer}</span>
              <Chip label={label(c)} />
            </div>
            <p className="text-xs text-slate-500">{fmtDate(c.createdAt)} · {KIND_LABEL[c.kind] ?? c.kind} · ödeme {usd(c.paymentUsd)}</p>
            <p className="font-bold text-emerald-400">{usd(c.commissionUsd)}</p>
          </div>
        ))}
      </div>
    </>
  );
}

function PayoutHistory({ rows }: { rows: PayoutView[] }) {
  if (rows.length === 0) return <Empty>Henüz çekim talebin yok.</Empty>;
  return (
    <ul className="divide-y divide-slate-800 text-sm">
      {rows.map((p) => (
        <li key={p.id} className="py-2 flex items-center justify-between gap-3">
          <span>
            <b>{usd(p.amountUsd)}</b>
            <span className="block text-[11px] text-slate-500">
              {fmtDate(p.requestedAt)}{p.decidedAt ? ` → ${fmtDate(p.decidedAt)}` : ""}{p.adminNote ? ` · ${p.adminNote}` : ""}
            </span>
          </span>
          <Chip label={PAYOUT_STATUS_LABEL[p.status] ?? p.status} />
        </li>
      ))}
    </ul>
  );
}

export default function PartnerCommissionsPage() {
  const com = usePartnerApi<CommissionsData>("/api/partner/commissions");
  const pay = usePartnerApi<PayoutsData>("/api/partner/payouts");
  if ((com.loading && !com.data) || (pay.loading && !pay.data)) return <Loading />;
  if (com.error || !com.data) return <ErrorBox message={com.error ?? "Veri alınamadı"} onRetry={com.reload} />;
  const { commissions, balance, ratePct } = com.data;
  const payouts = pay.data?.payouts ?? [];
  const refresh = () => { com.reload(); pay.reload(); };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-fuchsia-500/30 bg-gradient-to-r from-fuchsia-600/20 to-violet-600/10 p-4 text-sm font-semibold">
        %{ratePct} her ödemede — müşterin ilk ödemeyi de, her yenilemeyi de yapsa komisyon kazanırsın.
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Çekilebilir" value={usd(balance.availableUsd)} tone="text-emerald-400" />
        <Tile label="Bekleyen çekim" value={usd(balance.pendingUsd)} />
        <Tile label="Ödenen toplam" value={usd(balance.paidTotalUsd)} />
        <Tile label="Bu ay" value={usd(balance.earnedThisMonthUsd)} />
      </div>
      <BalanceBreakdown b={balance} />
      <div className="grid gap-4 md:grid-cols-2">
        <PayoutInfoForm />
        <PayoutRequestCard b={balance} hasOpen={payouts.some((p) => p.status === "requested")} onDone={refresh} />
      </div>
      <div className={CARD}>
        <p className="font-bold text-sm mb-2">Çekim geçmişi</p>
        <PayoutHistory rows={payouts} />
      </div>
      <div className="space-y-2">
        <p className="font-bold text-sm">Komisyon geçmişi</p>
        <CommissionTable rows={commissions} />
      </div>
    </div>
  );
}
