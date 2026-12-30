"use client";

import { Panel } from "./ui";
import { storeName } from "@/lib/store-name";
import { HeroCard } from "../auto-upload/hero-card";
import { DailyTargetCard } from "../auto-upload/daily-target-card";
import { MarginCard } from "../auto-upload/margin-card";
import { ListingQualityCard } from "../auto-upload/listing-quality-card";
import { ChoicesCard } from "../auto-upload/choices-card";
import { StoreAdvanced } from "../auto-upload/store-advanced";
import { AdvancedSettings, ADVANCED_KEYS } from "../auto-upload/advanced-settings";
import { RotationSection } from "./rotation-section";
import { useStoreProfile } from "../auto-upload/use-store-profile";
import type { PlanAccount } from "../auto-upload/types";
import type { useAutoUploadSettings } from "../auto-upload/use-settings";

type Settings = ReturnType<typeof useAutoUploadSettings>;
type Profile = Pick<ReturnType<typeof useStoreProfile>, "view" | "error" | "save">;

export function AutomationCard({ account, settings, profile, onStoreSaved }: {
  account: PlanAccount | null;
  settings: Settings;
  profile: Profile;
  onStoreSaved: () => void;
}) {
  const saveStore = async (patch: Parameters<typeof profile.save>[0]) => {
    const result = await profile.save(patch);
    if (result.ok) onStoreSaved();
    return result;
  };

  return <Panel title="Otomasyon">
    <HeroCard settings={settings.saved} lastLog={settings.logs[0] ?? null}
      onToggle={(enabled) => settings.save([], { autoUploadEnabled: enabled })} onRunNow={settings.runNow} />
    <DailyTargetCard account={account} userDailyLimit={settings.saved.uploadDailyLimit}
      shieldMode={profile.view?.account.shieldMode ?? null}
      onSaveUserLimit={(n) => settings.save([], { uploadDailyLimit: n })} onStoreSaved={onStoreSaved} />
    {account && <StoreAdvanced view={profile.view} loadError={profile.error?.message ?? null} onSave={saveStore} />}
    <MarginCard draft={settings.draft} saved={settings.saved}
      adRatePct={account?.adsEnabled && account.ads.campaignReady ? account.adRatePct : null}
      onChange={settings.set} onSave={() => settings.save(["uploadProfitMarginPct", "uploadMarginTiers", "uploadMinProfitAmount", "uploadMaxDeliveryDays"])} />
    <ListingQualityCard saved={settings.saved} loaded={settings.loaded} onToggle={(patch) => settings.save([], patch)} />
    <RotationSection accountId={account?.id ?? null} />
    <ChoicesCard storeName={account ? storeName(account) : null} view={profile.view}
      loadError={profile.error?.message ?? null} onSave={saveStore} />
    <AdvancedSettings draft={settings.draft} set={settings.set} onSave={() => settings.save(ADVANCED_KEYS)} />
  </Panel>;
}
