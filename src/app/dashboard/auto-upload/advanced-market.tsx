"use client";

// Gelişmiş ayarlar → Pazar + Uluslararası ücretler. Kaynak/hedef pazar kullanıcı seviyesindedir
// (worker: user.uploadSourceMarket / user.uploadEbaySite). Kapalı pazar (DE) koruması korunur.

import { isCrossMarket } from "@/lib/cross-market";
import { ebaySiteForSourceMarket, sourceMarketForEbaySite } from "@/lib/auto-upload-view";
import { isMarketplaceDisabled, MARKETPLACE_DISABLED_MESSAGE } from "@/lib/ebay-markets";
import type { Settings } from "./types";
import { C, FieldLabel, Hint, SectionTitle, inputStyle, selectStyle } from "./styles";

const SOURCE_CURRENCY_SYMBOL: Record<string, string> = { US: "$", UK: "£", DE: "€", AU: "A$" };

interface Props {
  draft: Settings;
  /** Seçili mağazanın eBay pazarı (varsa). */
  storeMarketplace: string | null;
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
}

const noticeBox = (tone: "warn" | "info"): React.CSSProperties => ({
  padding: "8px 10px", borderRadius: 8, marginBottom: 12, fontSize: "0.78rem", color: C.text, lineHeight: 1.5,
  background: tone === "warn" ? "rgba(255,165,0,0.08)" : "rgba(88,166,255,0.08)",
  border: `1px solid ${tone === "warn" ? "rgba(255,165,0,0.25)" : "rgba(88,166,255,0.25)"}`,
});

const linkBtn: React.CSSProperties = {
  background: "none", border: "none", padding: 0, color: C.accent, cursor: "pointer", textDecoration: "underline", fontSize: "0.78rem",
};

export function AdvancedMarket({ draft, storeMarketplace, set }: Props) {
  const cross = isCrossMarket(draft.uploadSourceMarket, draft.uploadEbaySite);
  const sym = SOURCE_CURRENCY_SYMBOL[draft.uploadSourceMarket] ?? "$";
  const storeSource = storeMarketplace ? sourceMarketForEbaySite(storeMarketplace) : null;
  // Yalnız eBay tarafı karşılaştırılır: farklı Amazon kaynağı bilinçli çapraz rotadır, onun uyarısı aşağıda.
  const followsStore = !storeMarketplace || !storeSource || draft.uploadEbaySite === storeMarketplace;
  const storeOpen = storeMarketplace !== null && !isMarketplaceDisabled(storeMarketplace);

  return (
    <>
      {!followsStore && storeOpen && storeMarketplace && storeSource && (
        <div style={noticeBox("warn")}>
          Seçili mağaza {storeMarketplace.replace("EBAY_", "eBay ")} pazarında ama yükleme eBay pazarı farklı.{" "}
          <button
            type="button"
            style={linkBtn}
            onClick={() => {
              set("uploadEbaySite", storeMarketplace);
              set("uploadSourceMarket", storeSource);
            }}
          >
            Mağazanın pazarına eşitle
          </button>{" "}
          (sonra aşağıdan kaydet)
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8, marginBottom: 12 }}>
        <div>
          <FieldLabel htmlFor="adv-source">Amazon pazarı</FieldLabel>
          <select id="adv-source" style={selectStyle} value={draft.uploadSourceMarket} onChange={(e) => set("uploadSourceMarket", e.target.value)}>
            <option value="US">🇺🇸 Amazon US</option>
            <option value="UK">🇬🇧 Amazon UK</option>
            <option value="DE">🇩🇪 Amazon Almanya</option>
            <option value="AU">🇦🇺 Amazon Avustralya</option>
          </select>
        </div>
        <div>
          <FieldLabel htmlFor="adv-ebay">eBay pazarı</FieldLabel>
          <select id="adv-ebay" style={selectStyle} value={draft.uploadEbaySite} onChange={(e) => set("uploadEbaySite", e.target.value)}>
            <option value="EBAY_US">🇺🇸 eBay US</option>
            <option value="EBAY_GB">🇬🇧 eBay UK</option>
            {/* Avrupa (DE) şimdilik kapalı: şirket/Impressum/KDV hazır olana kadar seçilemez */}
            <option value="EBAY_DE" disabled={isMarketplaceDisabled("EBAY_DE")}>
              🇩🇪 eBay Almanya{isMarketplaceDisabled("EBAY_DE") ? ` — ${MARKETPLACE_DISABLED_MESSAGE}` : ""}
            </option>
            <option value="EBAY_AU">🇦🇺 eBay Avustralya</option>
          </select>
        </div>
      </div>

      {cross ? (
        <>
          <div style={noticeBox("warn")}>
            Çapraz rota seçtin (Amazon {draft.uploadSourceMarket} → eBay {draft.uploadEbaySite.replace("EBAY_", "")}). Çalışır ama kargo
            daha yavaş, ek maliyet marjı yer. <strong>Önerilen: aynı ülke.</strong>{" "}
            <button
              type="button"
              style={linkBtn}
              onClick={() => set("uploadEbaySite", ebaySiteForSourceMarket(draft.uploadSourceMarket) ?? "EBAY_US")}
            >
              Aynı ülkeye geç
            </button>
          </div>
          <SectionTitle text="Uluslararası ücretler" />
          <div style={noticeBox("info")}>
            Farklı ülkeden alıp satıyorsun. eBay&apos;in bu satışlarda kestiği ücretleri sistem otomatik hesaba katar; aşağıdaki kalem
            yalnız Amazon&apos;dan gördüğün ekstra kargo/gümrük içindir.
          </div>
          <FieldLabel htmlFor="adv-cross">Ek kargo/gümrük payı (ürün başına, {sym})</FieldLabel>
          <input
            id="adv-cross" type="number" style={inputStyle} min={0} step={0.5} value={draft.crossExtraFixed}
            onChange={(e) => set("crossExtraFixed", parseFloat(e.target.value) || 0)}
          />
          <Hint>Bilmiyorsan 0 bırak — sorun değil, yalnız bu tek kalemi kaçırmış oluruz, gerisi otomatik.</Hint>
        </>
      ) : (
        <Hint>Önerilen rota: aynı ülke (Amazon US → eBay US, UK → UK, DE → DE). En hızlı kargo, ek kargo/gümrük payı yok.</Hint>
      )}
    </>
  );
}
