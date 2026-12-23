"use client";

// Ürün Deposu — eBay yükleme akışının tamamı tek sayfada: pazar yeri → depo → mağaza profili → tema →
// satış limiti → otomasyon → yüklenenler. Her kart kendi alanını kaydeder; sayfa yalnız orkestra eder.

import { useMemo, useState } from "react";
import useSWR from "swr";
import { Warehouse } from "lucide-react";
import { fetcher } from "@/lib/fetcher";
import { isMarketplaceDisabled } from "@/lib/ebay-markets";
import { RecentUploads } from "../auto-upload/recent-uploads";
import { StoreSelector } from "../auto-upload/store-selector";
import { C } from "../auto-upload/styles";
import type { PlanAccount, Settings } from "../auto-upload/types";
import { useAutoUploadSettings } from "../auto-upload/use-settings";
import { useStoreProfile } from "../auto-upload/use-store-profile";
import { AutomationCard } from "./automation-card";
import { DepotSummary } from "./depot-summary";
import { LimitCard } from "./limit-card";
import { MarketCard } from "./market-card";
import { StoreProfile } from "./store-profile";
import { UploadedProducts } from "./uploaded-products";

const MAX_COLUMN_WIDTH = 736;
const MARKET_KEYS: (keyof Settings)[] = ["uploadSourceMarket", "uploadEbaySite", "crossExtraFixed"];

export default function DepotPage() {
  const settings = useAutoUploadSettings();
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
  const onStoreSaved = () => void reloadAccounts();

  // Ayarlar gelmeden kart açılmaz: varsayılan değerler gerçek ayarların üstüne kaydedilmesin.
  if (settings.loadFailed) {
    return <div style={{ color: C.danger, padding: "1rem" }}>Ayarlar yüklenemedi. Sayfayı yenileyip tekrar dene.</div>;
  }
  if (!settings.loaded) return <div style={{ color: C.muted, padding: "1rem" }}>Ayarlar yükleniyor…</div>;

  return (
    <div style={{ color: C.text, maxWidth: MAX_COLUMN_WIDTH, margin: "0 auto", width: "100%", minWidth: 0 }}>
      <header style={{ marginBottom: 20 }}>
        <h1 style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 22, fontWeight: 700, margin: 0 }}>
          <Warehouse size={22} color={C.accent} /> Ürün Deposu
        </h1>
        <p style={{ color: C.muted, fontSize: 14, lineHeight: 1.55, margin: "6px 0 0" }}>
          Rakiplerde satışı kanıtlanmış ürünlerden oluşan havuz. Otomasyonu başlattığında mağazana buradan yüklenir.
        </p>
      </header>

      <StoreSelector accounts={accounts} selectedId={selected?.id ?? null} onSelect={setPickedId} />
      <MarketCard
        draft={settings.draft}
        storeMarketplace={selected?.marketplace ?? null}
        set={settings.set}
        onSave={() => settings.save(MARKET_KEYS)}
      />
      <DepotSummary market={settings.draft.uploadSourceMarket} />
      <StoreProfile
        key={selected?.id ?? "yok"}
        view={profile.view}
        loading={selected !== null && !profile.view && !profile.error}
        error={profile.error?.message ?? null}
        hasStore={selected !== null || !accountsRes}
        onSave={profile.save}
      />
      <LimitCard account={selected} />
      <AutomationCard account={selected} settings={settings} profile={profile} onStoreSaved={onStoreSaved} />
      <UploadedProducts />
      <RecentUploads logs={settings.logs} total={settings.logTotal} />
    </div>
  );
}
