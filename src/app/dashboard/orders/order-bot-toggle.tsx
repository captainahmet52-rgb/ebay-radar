"use client";

// "Siparişi bot versin" anahtarı — açıkken yeni eBay siparişlerini sipariş botu
// şirketin Amazon hesabıyla verir, takip numarası kendiliğinden eBay'e yüklenir.
import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";

interface BotSetting {
  enabled: boolean;
  feeUsd: number;
  balanceUsd: number;
}

export function OrderBotToggle() {
  const { data, mutate } = useSWR<{ data?: BotSetting }>("/api/settings/order-bot", fetcher);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s = data?.data;

  async function toggle(enabled: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/order-bot", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? "Kaydedilemedi");
      await mutate();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-700/50 bg-slate-900/60 p-4 flex flex-wrap items-start justify-between gap-4">
      <div className="max-w-2xl">
        <p className="text-white font-semibold text-sm">Siparişi bot versin</p>
        <p className="text-xs text-slate-400 mt-1">
          Açıkken yeni eBay siparişini sipariş botumuz Amazon&apos;dan alıcının adresine verir, takip numarasını
          eBay&apos;e kendisi yükler. Ücret: Amazon tutarı + sipariş başı ${(s?.feeUsd ?? 1).toFixed(2)}, cüzdandan.
          Sipariş öncesi pay (vergi/kargo için) ayrılır, artan anında iade edilir. Şimdilik amazon.com ürünleri.
          Kapalıyken siparişi kendin verirsin (eklentiyle ücretsiz).
        </p>
        {s?.enabled && s.balanceUsd < 20 && (
          <p className="text-xs text-amber-400 mt-1">
            Cüzdan bakiyen düşük (${s.balanceUsd.toFixed(2)}) — yetmezse bot bekler.{" "}
            <Link href="/dashboard/wallet" className="font-semibold underline hover:text-amber-300">
              Bakiye yükle
            </Link>
          </p>
        )}
        {error && <p className="text-xs text-red-400 mt-1">{error}</p>}
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
        <input
          type="checkbox"
          className="h-4 w-4 accent-violet-500"
          checked={s?.enabled ?? false}
          disabled={!s || busy}
          onChange={(e) => toggle(e.target.checked)}
        />
        {s?.enabled ? "Açık" : "Kapalı"}
      </label>
    </div>
  );
}
