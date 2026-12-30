"use client";
import { useState } from "react";
import useSWR from "swr";
import { PLAN_LIST, PRO_PLUS_PLANS, type PlanId } from "@/lib/plans";
import { ADMIN_COMP_UNTIL, type AdminDuration } from "@/lib/store-access";
import { storeName } from "@/lib/store-name";

interface UserStore {
  id: string;
  ebayUserId: string;
  ebayUsername?: string | null;
  marketplace: string;
  isActive: boolean;
  activatedAt: string | null;
  paidUntil: string | null;
  createdAt: string;
  plan: string;
  productLimit: number;
  depotSource: string;
  needsReauth: boolean;
  reauthSince: string | null;
  user: {
    id: string;
    email: string;
    plan: string;
    referredBy: { email: string; partnerDiscountPct: number; isAffiliate: boolean } | null;
  };
}

// Aktifleştir/paket değiştir dropdown'unda gösterilen seçenekler (ana grid + Pro+).
const PLAN_OPTIONS = [...PLAN_LIST, ...PRO_PLUS_PLANS];

// Mağazanın oto-yükleme depo kaynağı (admin seçer)
const DEPOT_OPTIONS = [
  { value: "mixed", label: "Karışık (iki depodan)" },
  { value: "prime", label: "Prime depo" },
  { value: "normal", label: "Normal depo" },
];

const DURATION_OPTIONS: { value: AdminDuration; label: string }[] = [
  { value: "30", label: "30 gün" },
  { value: "90", label: "90 gün" },
  { value: "365", label: "1 yıl" },
  { value: "comp", label: "Süresiz (hediye)" },
];
const DEFAULT_DURATION: AdminDuration = "30";

function paidUntilLabel(paidUntil: string | null): string {
  if (!paidUntil) return "—";
  const d = new Date(paidUntil);
  if (d.getTime() >= ADMIN_COMP_UNTIL.getTime()) return "Süresiz";
  return d.toLocaleDateString("tr-TR");
}

const fetcher = (url: string) =>
  fetch(url).then((r) => r.json()) as Promise<{ data: UserStore[] }>;

function marketLabel(m: string): string {
  const map: Record<string, string> = {
    EBAY_US: "🇺🇸 US", EBAY_GB: "🇬🇧 UK", EBAY_DE: "🇩🇪 DE",
  };
  return map[m] ?? m.replace("EBAY_", "");
}

export default function AdminUserStoresPage() {
  const { data, mutate, isLoading } = useSWR("/api/admin/user-stores", fetcher);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  // Satır başına seçili paket — dropdown'da değiştirilince burada tutulur,
  // sunucudan yeni veri gelince (mutate) hâlâ boşsa mağazanın gerçek planına düşer.
  const [selectedPlan, setSelectedPlan] = useState<Record<string, PlanId>>({});
  const [selectedDuration, setSelectedDuration] = useState<Record<string, AdminDuration>>({});
  // Müşteriden gerçekte alınan tutar ($) — boşsa sunucu paket fiyatını kullanır (partner komisyonu için).
  const [paidAmount, setPaidAmount] = useState<Record<string, string>>({});

  const stores = data?.data ?? [];
  const filtered = q
    ? stores.filter(
        (s) =>
          s.user.email.toLowerCase().includes(q.toLowerCase()) ||
          s.ebayUserId.toLowerCase().includes(q.toLowerCase()) ||
          (s.ebayUsername ?? "").toLowerCase().includes(q.toLowerCase())
      )
    : stores;

  function planFor(s: UserStore): PlanId {
    return selectedPlan[s.id] ?? (s.plan as PlanId);
  }

  function durationFor(s: UserStore): AdminDuration {
    return selectedDuration[s.id] ?? DEFAULT_DURATION;
  }

  // duration verilmezse (paket değişikliği) sunucu mevcut bitiş tarihini korur.
  async function patch(id: string, isActive: boolean, plan: PlanId, duration?: AdminDuration) {
    setBusyId(id);
    const rawAmount = paidAmount[id]?.trim();
    const paidAmountUsd = duration && rawAmount ? Number(rawAmount.replace(",", ".")) : undefined;
    if (paidAmountUsd !== undefined && (!Number.isFinite(paidAmountUsd) || paidAmountUsd < 0)) {
      alert("Alınan ödeme tutarı geçersiz");
      setBusyId(null);
      return;
    }
    try {
      const res = await fetch("/api/admin/user-stores", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: id, isActive, plan, duration, paidAmountUsd }),
      });
      if (res.ok) {
        if (duration) setPaidAmount((prev) => ({ ...prev, [id]: "" }));
        mutate();
      } else {
        const j = await res.json();
        alert(j.error ?? "Hata");
      }
    } finally {
      setBusyId(null);
    }
  }

  async function changeDepot(s: UserStore, depotSource: string) {
    setBusyId(s.id);
    try {
      const res = await fetch(`/api/admin/stores/${s.id}/depot-source`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ depotSource }),
      });
      if (res.ok) {
        mutate();
      } else {
        const j = await res.json().catch(() => ({}));
        alert(j.error ?? "Hata");
      }
    } finally {
      setBusyId(null);
    }
  }

  function toggle(s: UserStore) {
    return patch(s.id, !s.isActive, planFor(s), s.isActive ? undefined : durationFor(s));
  }

  function extend(s: UserStore) {
    return patch(s.id, true, planFor(s), durationFor(s));
  }

  function changePlan(s: UserStore, plan: PlanId) {
    setSelectedPlan((prev) => ({ ...prev, [s.id]: plan }));
    // Zaten aktif bir mağazanın paketini hemen uygula (upgrade/downgrade).
    // Henüz aktif değilse sadece seçimi hatırla — Aktifleştir'e basınca uygulanır.
    if (s.isActive) void patch(s.id, true, plan);
  }

  const activeCount = stores.filter((s) => s.isActive).length;

  return (
    <div className="max-w-5xl">
      <h1 className="text-xl font-bold mb-1">Müşteri Mağazaları</h1>
      <p className="text-sm text-slate-400 mb-4">
        Kullanıcı eBay mağazalarını ödemesiz aktifleştir/pasifleştir, paketini ve
        süresini seç (patron yetkisi — plan limiti yok; IBAN’dan ödeme alınan
        müşteriler için buradan paket ata). Süre dolunca mağaza otomatik dondurulur.
      </p>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-4">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="E-posta veya eBay kullanıcı adı ara…"
          className="flex-1 min-w-[12rem] bg-slate-800 border border-slate-700/50 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500/50"
        />
        <span className="text-sm text-slate-400">
          Aktif: <span className="text-emerald-400 font-bold">{activeCount}</span> / {stores.length}
        </span>
      </div>

      {isLoading ? (
        <p className="text-slate-400 text-sm">Yükleniyor…</p>
      ) : filtered.length === 0 ? (
        <p className="text-slate-500 text-sm">Mağaza bulunamadı.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-700/50">
          <table className="w-full text-sm">
            <thead className="bg-slate-900/60 text-slate-400 text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Kullanıcı</th>
                <th className="px-4 py-3 font-medium">eBay Mağaza</th>
                <th className="px-4 py-3 font-medium">Pazar</th>
                <th className="px-4 py-3 font-medium">Plan</th>
                <th className="px-4 py-3 font-medium">Depo</th>
                <th className="px-4 py-3 font-medium">Durum</th>
                <th className="px-4 py-3 font-medium">Bitiş</th>
                <th className="px-4 py-3 font-medium text-right">İşlem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {filtered.map((s) => (
                <tr key={s.id} className="hover:bg-white/5">
                  <td className="px-4 py-3 text-slate-300">
                    {s.user.email}
                    {s.user.referredBy?.isAffiliate && (
                      <span
                        title={`Partner: ${s.user.referredBy.email}`}
                        className="ml-2 text-[10px] font-medium px-2 py-0.5 rounded-full bg-fuchsia-500/15 text-fuchsia-300 whitespace-nowrap"
                      >
                        Partner: %{s.user.referredBy.partnerDiscountPct} indirim
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-white font-medium">
                    {storeName(s)}
                    {s.needsReauth && (
                      <span
                        title={s.reauthSince ? `Kopma: ${new Date(s.reauthSince).toLocaleString("tr-TR")}` : undefined}
                        className="ml-2 text-[10px] font-medium px-2 py-0.5 rounded-full bg-red-500/15 text-red-400 whitespace-nowrap"
                      >
                        Bağlantı koptu
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-400">{marketLabel(s.marketplace)}</td>
                  <td className="px-4 py-3">
                    <select
                      value={planFor(s)}
                      onChange={(e) => changePlan(s, e.target.value as PlanId)}
                      disabled={busyId === s.id}
                      className="bg-slate-800 border border-slate-700/50 rounded-lg px-2 py-1 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-violet-500/50 disabled:opacity-50"
                    >
                      {PLAN_OPTIONS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.productLimit.toLocaleString("tr-TR")} ürün)
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={s.depotSource}
                      onChange={(e) => void changeDepot(s, e.target.value)}
                      disabled={busyId === s.id}
                      aria-label="Depo kaynağı"
                      className="bg-slate-800 border border-slate-700/50 rounded-lg px-2 py-1 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-violet-500/50 disabled:opacity-50"
                    >
                      {DEPOT_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    {s.isActive ? (
                      <span className="text-xs font-medium px-2 py-1 rounded-full bg-emerald-500/15 text-emerald-400">
                        Aktif
                      </span>
                    ) : (
                      <span className="text-xs font-medium px-2 py-1 rounded-full bg-slate-500/15 text-slate-400">
                        Pasif
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-300">
                    {s.isActive ? paidUntilLabel(s.paidUntil) : "—"}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      value={paidAmount[s.id] ?? ""}
                      onChange={(e) => setPaidAmount((prev) => ({ ...prev, [s.id]: e.target.value }))}
                      disabled={busyId === s.id}
                      placeholder="boşsa paket fiyatı"
                      aria-label="Alınan ödeme ($)"
                      title="Alınan ödeme $ — partner komisyonu bunun üzerinden hesaplanır"
                      className="mr-2 w-32 bg-slate-800 border border-slate-700/50 rounded-lg px-2 py-1 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-violet-500/50 disabled:opacity-50"
                    />
                    <select
                      value={durationFor(s)}
                      onChange={(e) =>
                        setSelectedDuration((prev) => ({ ...prev, [s.id]: e.target.value as AdminDuration }))
                      }
                      disabled={busyId === s.id}
                      aria-label="Süre"
                      className="mr-2 bg-slate-800 border border-slate-700/50 rounded-lg px-2 py-1 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-violet-500/50 disabled:opacity-50"
                    >
                      {DURATION_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                    {s.isActive && (
                      <button
                        onClick={() => extend(s)}
                        disabled={busyId === s.id}
                        className="mr-2 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50 bg-violet-600 hover:bg-violet-500 text-white"
                      >
                        Süre uzat
                      </button>
                    )}
                    <button
                      onClick={() => toggle(s)}
                      disabled={busyId === s.id}
                      className={`text-xs font-medium px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50 ${
                        s.isActive
                          ? "bg-slate-700 hover:bg-slate-600 text-slate-200"
                          : "bg-emerald-600 hover:bg-emerald-500 text-white"
                      }`}
                    >
                      {busyId === s.id ? "…" : s.isActive ? "Pasifleştir" : "Aktifleştir"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
