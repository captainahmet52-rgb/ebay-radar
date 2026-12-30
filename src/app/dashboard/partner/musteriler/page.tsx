"use client";

// Partner Paneli → Müşterilerim: getirdiğin kişiler, durumları ve senin kazancın.
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { storeName } from "@/lib/store-name";
import type { CustomerView } from "@/lib/partner/customers";
import { CARD, usd } from "../_components/ui";
import { Chip, Empty, ErrorBox, Loading } from "../_components/core-parts";
import { fmtDate, usePartnerApi } from "../_components/use-partner-api";

function planLabel(c: CustomerView): string {
  const names = c.stores.map((s) => s.plan).filter(Boolean);
  return names.length ? [...new Set(names)].join(", ") : "—";
}

function Details({ c }: { c: CustomerView }) {
  return (
    <div className="text-xs text-slate-300 space-y-2">
      <p>
        Sonraki yenileme: <b>{fmtDate(c.nextRenewalAt)}</b>
        {c.nextRenewalAt && <> · beklenen komisyon <b className="text-emerald-400">{usd(c.expectedCommissionUsd)}</b></>}
      </p>
      {c.stores.length === 0 ? (
        <p className="text-slate-500">Henüz eBay mağazası bağlamamış.</p>
      ) : (
        <ul className="space-y-1">
          {c.stores.map((s) => (
            <li key={s.ebayUserId} className="rounded-lg bg-slate-800/60 px-3 py-2">
              <b>{storeName(s)}</b> · {s.plan} · {s.isActive ? "aktif" : "pasif"}
              <span className="block text-slate-500">
                Aktif olma: {fmtDate(s.activatedAt)} · Ödeme bitiş: {fmtDate(s.paidUntil)} · Deneme bitiş: {fmtDate(s.trialEndsAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Row({ c, open, onToggle }: { c: CustomerView; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className="hover:bg-white/5 cursor-pointer" onClick={onToggle}>
        <td className="px-3 py-2 font-medium">{c.email}</td>
        <td className="px-3 py-2"><Chip label={c.status} /></td>
        <td className="px-3 py-2 text-slate-400">{planLabel(c)}</td>
        <td className="px-3 py-2">{usd(c.paidUsd)}</td>
        <td className="px-3 py-2 font-bold text-emerald-400">{usd(c.earnedUsd)}</td>
        <td className="px-3 py-2 text-slate-400">{fmtDate(c.joinedAt)}</td>
        <td className="px-3 py-2">
          <button aria-label="Ayrıntı" aria-expanded={open} className="text-slate-400">
            <ChevronDown className={`w-4 h-4 transition ${open ? "rotate-180" : ""}`} />
          </button>
        </td>
      </tr>
      {open && (
        <tr className="bg-slate-900/40">
          <td colSpan={7} className="px-3 py-3"><Details c={c} /></td>
        </tr>
      )}
    </>
  );
}

function MobileCard({ c, open, onToggle }: { c: CustomerView; open: boolean; onToggle: () => void }) {
  return (
    <div className={`${CARD} space-y-2`}>
      <button onClick={onToggle} className="w-full flex items-start justify-between gap-2 text-left" aria-expanded={open}>
        <span>
          <span className="block font-semibold text-sm">{c.email}</span>
          <span className="block text-[11px] text-slate-500">Kayıt: {fmtDate(c.joinedAt)} · {planLabel(c)}</span>
        </span>
        <Chip label={c.status} />
      </button>
      <div className="flex justify-between text-xs">
        <span className="text-slate-400">Ödediği {usd(c.paidUsd)}</span>
        <span className="font-bold text-emerald-400">Senin kazancın {usd(c.earnedUsd)}</span>
      </div>
      {open && <Details c={c} />}
    </div>
  );
}

export default function PartnerCustomersPage() {
  const { data, error, loading, reload } = usePartnerApi<{ customers: CustomerView[] }>("/api/partner/customers");
  const [openId, setOpenId] = useState<string | null>(null);
  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorBox message={error ?? "Veri alınamadı"} onRetry={reload} />;
  const list = data.customers;
  if (list.length === 0) return <Empty>Henüz müşterin yok. Özet sayfasındaki linkini paylaş.</Empty>;
  const toggle = (id: string) => setOpenId((cur) => (cur === id ? null : id));

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-400">{list.length} müşteri. Gizlilik için e-postalar kısaltılır.</p>
      <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full text-sm">
          <thead className="bg-slate-900/60 text-slate-400 text-left text-xs">
            <tr>
              {["Müşteri", "Durum", "Paket", "Ödediği", "Senin kazancın", "Kayıt", ""].map((h) => (
                <th key={h} className="px-3 py-2 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {list.map((c) => <Row key={c.id} c={c} open={openId === c.id} onToggle={() => toggle(c.id)} />)}
          </tbody>
        </table>
      </div>
      <div className="md:hidden space-y-2">
        {list.map((c) => <MobileCard key={c.id} c={c} open={openId === c.id} onToggle={() => toggle(c.id)} />)}
      </div>
    </div>
  );
}
