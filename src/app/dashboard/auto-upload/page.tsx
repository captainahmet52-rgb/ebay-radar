"use client";

// Otomatik Yükleme — sade akış: Başlat/Durdur → mağaza → günde kaç ürün → kâr marjı → nasıl yüklensin →
// (kapalı) gelişmiş ayarlar → son yüklemeler. Her kart kendi alanını kaydeder; sayfa yalnız orkestra eder.

import { useMemo, useState } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import { isMarketplaceDisabled } from "@/lib/ebay-markets";
import { Robot } from "./icons";
import { HeroCard } from "./hero-card";
import { StoreSelector } from "./store-selector";
import { DailyTargetCard } from "./daily-target-card";
import { MarginCard } from "./margin-card";
import { ChoicesCard } from "./choices-card";
import { AdvancedSettings, ADVANCED_KEYS } from "./advanced-settings";
import { RecentUploads } from "./recent-uploads";
import { useAutoUploadSettings } from "./use-settings";
import { useStoreProfile } from "./use-store-profile";
import type { PlanAccount } from "./types";
import { C } from "./styles";

const MAX_COLUMN_WIDTH = 880;

export default function AutoUploadPage() {
  const { saved, draft, loaded, loadFailed, set, save, logs, logTotal, runNow } = useAutoUploadSettings();
  const { data: accountsRes, mutate: reloadAccounts } = useSWR<{ data: PlanAccount[] }>("/api/ebay/accounts", fetcher);
  const accounts = useMemo(() => accountsRes?.data ?? [], [accountsRes]);

  // Varsayılan mağaza: ilk aktif ve kapalı olmayan pazardaki; yoksa ilki.
  const [pickedId, setPickedId] = useState<string | null>(null);
  const selected =
    accounts.find((a) => a.id === pickedId) ??
    accounts.find((a) => a.isActive && !isMarketplaceDisabled(a.marketplace)) ??
    accounts[0] ??
    null;

  const profile = useStoreProfile(selected?.id ?? null);
  const storeSave = async (patch: Parameters<typeof profile.save>[0]) => {
    const r = await profile.save(patch);
    if (r.ok) void reloadAccounts();
    return r;
  };

  if (loadFailed) {
    return <div style={{ color: C.danger, padding: "1rem" }}>Ayarlar yüklenemedi. Sayfayı yenileyip tekrar dene.</div>;
  }
  if (!loaded) return <div style={{ color: C.muted, padding: "1rem" }}>Ayarlar yükleniyor…</div>;

  return (
    <div style={{ color: C.text, maxWidth: MAX_COLUMN_WIDTH, margin: "0 auto", width: "100%" }}>
      <h4 style={{ fontWeight: 700, margin: "0 0 1rem", display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ color: C.accent }}><Robot /></span>
        Otomatik Yükleme
      </h4>

      <HeroCard
        settings={saved}
        lastLog={logs[0] ?? null}
        onToggle={(enabled) => save([], { autoUploadEnabled: enabled })}
        onRunNow={runNow}
      />

      <StoreSelector accounts={accounts} selectedId={selected?.id ?? null} onSelect={setPickedId} />

      <DailyTargetCard
        account={selected}
        userDailyLimit={saved.uploadDailyLimit}
        shieldMode={profile.view?.account.shieldMode ?? null}
        onSaveUserLimit={(n) => save([], { uploadDailyLimit: n })}
        onStoreSaved={() => void reloadAccounts()}
      />

      <MarginCard
        draft={draft}
        savedMargin={saved.uploadProfitMarginPct}
        onChange={(pct) => set("uploadProfitMarginPct", pct)}
        onSave={() => save(["uploadProfitMarginPct"])}
      />

      <ChoicesCard
        storeName={selected?.ebayUserId ?? null}
        view={profile.view}
        loadError={profile.error?.message ?? null}
        onSave={storeSave}
      />

      <AdvancedSettings
        draft={draft}
        set={set}
        onSave={() => save(ADVANCED_KEYS)}
        storeName={selected?.ebayUserId ?? null}
        storeMarketplace={selected?.marketplace ?? null}
        view={profile.view}
        loadError={profile.error?.message ?? null}
        onSaveStore={storeSave}
      />

      <RecentUploads logs={logs} total={logTotal} />
    </div>
  );
}
