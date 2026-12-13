"use client";

// Mağaza profili: hangi ürünler bu mağazaya yüklensin? (kategori + eBay fiyat bandı + tema).
// Birden fazla mağaza varsa üstten seçilir. Her değişiklik anında kaydedilir; "hazır ürün" sayacı canlıdır.

import { useState } from "react";
import useSWR from "swr";
import { AlertTriangle, PackageCheck, Store } from "lucide-react";
import { Card } from "@/components/ui/card";
import { fetcher } from "@/lib/fetcher";
import type { UploadProfileView } from "@/lib/ebay/upload-profile";
import { isMarketplaceDisabled } from "@/lib/ebay-markets";
import { ProfileCategories } from "./profile-categories";
import { ProfilePriceBand } from "./profile-price-band";
import { ProfileTheme } from "./profile-theme";

interface AccountRow {
  id: string;
  ebayUserId: string;
  marketplace: string;
  isActive: boolean;
}

type Patch = Record<string, unknown>;

export function StoreProfile() {
  const { data: accountsResp } = useSWR<{ data: AccountRow[] }>("/api/ebay/accounts", fetcher, { revalidateOnFocus: false });
  const accounts = (accountsResp?.data ?? []).filter((a) => !isMarketplaceDisabled(a.marketplace));
  const [picked, setPicked] = useState<string | null>(null);
  const accountId = picked && accounts.some((a) => a.id === picked) ? picked : (accounts[0]?.id ?? null);

  const { data, error, isLoading, mutate } = useSWR<{ data: UploadProfileView }>(
    accountId ? `/api/ebay/accounts/${accountId}/upload-plan` : null,
    fetcher,
    { revalidateOnFocus: false }
  );
  const view = data?.data;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save(patch: Patch) {
    if (!accountId) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/ebay/accounts/${accountId}/upload-plan`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Kaydedilemedi");
      setMsg("Kaydedildi ✓");
      await mutate();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setBusy(false);
    }
  }

  if (accountsResp && accounts.length === 0) {
    return (
      <Card className="mb-6 p-4 sm:p-6">
        <p className="text-sm text-slate-300 flex items-center gap-2">
          <Store className="h-4 w-4 text-violet-400" /> Mağaza profili için önce bir eBay mağazası bağla.
        </p>
      </Card>
    );
  }

  return (
    <Card variant="glow" className="mb-6 space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <Store className="h-5 w-5 text-violet-400" /> Mağaza profili
        </h2>
        {accounts.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {accounts.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setPicked(a.id)}
                className={`rounded-full border px-3 py-1.5 sm:py-1 text-xs transition-colors ${
                  a.id === accountId
                    ? "border-violet-500/70 bg-violet-500/20 text-white"
                    : "border-slate-700/60 text-slate-300 hover:border-violet-500/40"
                }`}
              >
                {a.ebayUserId}
              </button>
            ))}
          </div>
        )}
      </div>

      {isLoading && <p className="text-sm text-slate-400">Profil yükleniyor…</p>}
      {error && <p className="text-sm text-amber-300">Profil alınamadı: {error.message}</p>}

      {view && (
        <>
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 flex flex-wrap items-center gap-3">
            <PackageCheck className="h-5 w-5 text-emerald-400" />
            <p className="text-sm text-emerald-100">
              <b className="text-lg text-white">{view.readyCount.toLocaleString("tr-TR")}</b> ürün yüklenmeye hazır
              <span className="text-emerald-200/70"> — bu mağazanın şu anki filtreleriyle</span>
            </p>
            {msg && <span className="ml-auto text-xs text-slate-300">{msg}</span>}
          </div>

          {view.warnings.length > 0 && (
            <ul className="space-y-1">
              {view.warnings.map((w) => (
                <li key={w} className="flex items-start gap-2 text-xs text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" /> {w}
                </li>
              ))}
            </ul>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <ProfileCategories view={view} busy={busy} onChange={(c) => save({ uploadCategories: c })} />
            <ProfilePriceBand view={view} busy={busy} onChange={(min, max) => save({ ebayPriceMin: min, ebayPriceMax: max })} />
          </div>
          <ProfileTheme view={view} busy={busy} onPrioritize={(kw) => save({ priorityKeyword: kw })} />
        </>
      )}
    </Card>
  );
}
