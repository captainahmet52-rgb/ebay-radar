"use client";

import { useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { fetcher } from "@/lib/fetcher";
import { storeName } from "@/lib/store-name";

interface ReauthStore {
  id: string;
  ebayUserId: string;
  ebayUsername?: string | null;
}

/** eBay bağlantısı kopan mağaza varsa tüm panel sayfalarında kırmızı uyarı (kapatılamaz — sorun sürüyor). */
export function ReauthBanner() {
  const { data } = useSWR<{ data: ReauthStore[] }>("/api/ebay/reauth-status", fetcher, {
    refreshInterval: 5 * 60 * 1000,
  });
  const [connecting, setConnecting] = useState(false);
  const stores = data?.data ?? [];
  if (stores.length === 0) return null;

  async function reconnect() {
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

  return (
    <div role="alert" className="bg-red-500/15 border border-red-500/30 rounded-2xl mb-4 px-4 py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="flex items-start gap-2 text-sm min-w-0">
        <AlertTriangle className="h-4 w-4 text-red-400 flex-shrink-0 mt-0.5" />
        <div className="text-slate-200 space-y-0.5 min-w-0">
          {stores.map((s) => (
            <p key={s.id} className="break-words">
              <span className="font-semibold text-white">{storeName(s)}</span> mağazanın eBay bağlantısı koptu.{" "}
              <span className="text-red-300">Yeni ilanlar gönderilemiyor.</span> Hemen yeniden bağla.
            </p>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        <button
          onClick={reconnect}
          disabled={connecting}
          className="min-h-10 sm:min-h-0 flex-1 sm:flex-none text-xs bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white px-3 py-2 sm:py-1.5 rounded-lg transition-colors font-medium"
        >
          {connecting ? "Yönlendiriliyor…" : "Yeniden bağla"}
        </button>
        <Link
          href="/dashboard/stores"
          className="min-h-10 sm:min-h-0 inline-flex items-center text-xs text-red-200 hover:text-white underline underline-offset-2 px-1"
        >
          Mağazalarım
        </Link>
      </div>
    </div>
  );
}
