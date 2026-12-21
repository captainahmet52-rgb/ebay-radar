"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Zap, X } from "lucide-react";
import { getPlan } from "@/lib/plans";

const ACTIVE_STORE_DISMISS_KEY = "trial-banner-active-store-dismissed";

interface ActiveStore {
  plan: string | null;
  paidUntil: string;
  isComp: boolean;
}

interface TrialStatus {
  onTrial: boolean;
  daysLeft: number;
  hasSubscription: boolean;
  trialExpired: boolean;
  trialStarted: boolean;
  activeStore: ActiveStore | null;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function TrialBanner() {
  const [status, setStatus] = useState<TrialStatus | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    fetch("/api/user/trial-status")
      .then((r) => r.json())
      .then((data: TrialStatus) => {
        setStatus(data);
        if (data.activeStore) {
          try {
            setDismissed(
              localStorage.getItem(ACTIVE_STORE_DISMISS_KEY) === data.activeStore.paidUntil
            );
          } catch {
            // localStorage erişilemezse banner gösterilmeye devam eder
          }
        }
      })
      .catch(() => {});
  }, []);

  if (!status || dismissed) return null;

  // Admin aktivasyonu / mağaza paketi aktif → yeşil bilgi çubuğu
  if (status.activeStore) {
    const { plan, paidUntil, isComp } = status.activeStore;
    const planName = (plan && getPlan(plan)?.name) || plan || "Paket";
    const dismiss = () => {
      try {
        localStorage.setItem(ACTIVE_STORE_DISMISS_KEY, paidUntil);
      } catch {
        // localStorage erişilemezse sadece bu oturumda gizlenir
      }
      setDismissed(true);
    };
    return (
      <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl mb-4 px-4 py-2.5 flex items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-2 text-sm min-w-0">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 flex-shrink-0" />
          <span className="text-slate-300">
            Paketin aktif: <span className="text-emerald-300 font-semibold">{planName}</span> —{" "}
            {isComp ? "süresiz" : `${formatDate(paidUntil)} tarihine kadar`}
          </span>
        </div>
        <button
          onClick={dismiss}
          aria-label="Kapat"
          className="text-slate-500 hover:text-slate-300 transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  if (status.hasSubscription) return null;

  // Henüz mağaza bağlanmamış → trial başlamamış
  if (!status.trialStarted) {
    return (
      <div className="bg-violet-600/10 border border-violet-500/20 rounded-2xl mb-4 px-4 py-2.5 flex items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-2 text-sm min-w-0">
          <Zap className="h-4 w-4 text-violet-400 flex-shrink-0" />
          <span className="text-slate-300">
            eBay mağazanı bağla ve{" "}
            <span className="text-white font-semibold">7 günlük ücretsiz denemeyi</span> başlat.
          </span>
        </div>
        <Link
          href="/dashboard/stores"
          className="flex-shrink-0 text-xs bg-violet-600 hover:bg-violet-500 text-white px-3 py-1.5 rounded-lg transition-colors font-medium"
        >
          Mağaza Bağla
        </Link>
      </div>
    );
  }

  // Trial aktif
  if (status.onTrial) {
    const isLow = status.daysLeft <= 2;
    return (
      <div
        className={`border rounded-2xl mb-4 px-4 py-2.5 flex items-center justify-between gap-3 sm:gap-4 ${
          isLow
            ? "bg-amber-500/10 border-amber-500/20"
            : "bg-blue-500/10 border-blue-500/20"
        }`}
      >
        <div className="flex items-center gap-2 text-sm min-w-0">
          <Zap
            className={`h-4 w-4 flex-shrink-0 ${isLow ? "text-amber-400" : "text-blue-400"}`}
          />
          <span className="text-slate-300">
            Deneme süresi:{" "}
            <span className={`font-semibold ${isLow ? "text-amber-300" : "text-white"}`}>
              {status.daysLeft} gün kaldı
            </span>
            {isLow && " — süre dolmadan planını seç!"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/dashboard/pricing"
            className="flex-shrink-0 text-xs bg-violet-600 hover:bg-violet-500 text-white px-3 py-1.5 rounded-lg transition-colors font-medium"
          >
            Plan Al
          </Link>
          {!isLow && (
            <button
              onClick={() => setDismissed(true)}
              className="text-slate-500 hover:text-slate-300 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  // Trial doldu
  return (
    <div className="bg-red-500/10 border border-red-500/20 rounded-2xl mb-4 px-4 py-2.5 flex items-center justify-between gap-3 sm:gap-4">
      <div className="flex items-center gap-2 text-sm min-w-0">
        <AlertTriangle className="h-4 w-4 text-red-400 flex-shrink-0" />
        <span className="text-slate-300">
          <span className="text-red-400 font-semibold">Deneme süreniz doldu.</span>{" "}
          Sisteme erişmek için bir plan seçin.
        </span>
      </div>
      <Link
        href="/dashboard/pricing"
        className="flex-shrink-0 text-xs bg-red-600 hover:bg-red-500 text-white px-3 py-1.5 rounded-lg transition-colors font-medium"
      >
        Plan Seç
      </Link>
    </div>
  );
}
