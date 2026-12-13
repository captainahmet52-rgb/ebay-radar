"use client";

// Özet / Müşteriler / Komisyonlar sayfalarının ortak küçük parçaları.
import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { CARD } from "./ui";

export function Tile({ label, value, hint, tone = "text-white" }: { label: string; value: ReactNode; hint?: string; tone?: string }) {
  return (
    <div className={CARD}>
      <p className="text-xs text-slate-400">{label}</p>
      <p className={`text-2xl font-black mt-1 ${tone}`}>{value}</p>
      {hint && <p className="text-[11px] text-slate-500 mt-1">{hint}</p>}
    </div>
  );
}

export function Loading() {
  return (
    <div className="flex items-center gap-2 text-sm text-slate-400 py-8 justify-center">
      <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200 flex items-center justify-between gap-3">
      <span>{message}</span>
      {onRetry && (
        <button onClick={onRetry} className="text-xs font-semibold underline shrink-0">
          Tekrar dene
        </button>
      )}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-slate-500 text-center py-6">{children}</p>;
}

const CHIP_TONES: Record<string, string> = {
  "Ödüyor": "bg-emerald-500/15 text-emerald-300",
  "Süresi doldu": "bg-rose-500/15 text-rose-300",
  "Denemede": "bg-sky-500/15 text-sky-300",
  "Henüz ödemedi": "bg-slate-500/20 text-slate-300",
  "Bekliyor": "bg-amber-500/15 text-amber-300",
  "Ödendi": "bg-emerald-500/15 text-emerald-300",
  "Reddedildi": "bg-rose-500/15 text-rose-300",
  "Çekilebilir": "bg-violet-500/15 text-violet-300",
  "İptal": "bg-slate-500/20 text-slate-400",
};

export function Chip({ label }: { label: string }) {
  return (
    <span className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${CHIP_TONES[label] ?? CHIP_TONES["İptal"]}`}>
      {label}
    </span>
  );
}

export const COMMISSION_STATUS_LABEL: Record<string, string> = {
  earned: "Çekilebilir",
  paid: "Ödendi",
  void: "İptal",
};
export const PAYOUT_STATUS_LABEL: Record<string, string> = {
  requested: "Bekliyor",
  paid: "Ödendi",
  rejected: "Reddedildi",
};
export const KIND_LABEL: Record<string, string> = { first: "İlk ödeme", renewal: "Yenileme" };
