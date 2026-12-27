"use client";

import { marginTiersSchema, type MarginTier } from "@/lib/margin-tiers";
import { C, inputStyle } from "./styles";

interface Props {
  tiers: MarginTier[];
  sourceSymbol: string;
  onChange: (tiers: MarginTier[]) => void;
}

export function MarginTiersEditor({ tiers, sourceSymbol, onChange }: Props) {
  const tierError = tiers.length > 0 && !marginTiersSchema.safeParse(tiers).success;

  return (
    <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
      {tiers.map((tier, index) => {
        const lower = index === 0 ? "0" : `${sourceSymbol}${tiers[index - 1].upTo}`;
        const range = index === tiers.length - 1
          ? `${lower} ve üzeri`
          : `${lower} – ${sourceSymbol}${tier.upTo}`;

        return (
          <div key={index} className="ln-oto-kademe" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
            <label style={{ flex: "1 1 110px", color: C.text }}>
              {range}
              {tier.upTo !== null && (
                <input
                  aria-label={`Kademe ${index + 1} Amazon maliyeti sınırı (${sourceSymbol})`}
                  type="number"
                  min={1}
                  value={tier.upTo}
                  onChange={(event) => onChange(tiers.map((item, itemIndex) =>
                    itemIndex === index
                      ? { ...item, upTo: event.target.value === "" ? 0 : Number(event.target.value) }
                      : item
                  ))}
                  style={{ ...inputStyle, width: "100%" }}
                />
              )}
            </label>
            <label style={{ flex: "0 1 90px", color: C.text }}>
              Kâr %
              <input
                aria-label={`Kademe ${index + 1} kâr yüzdesi`}
                type="number"
                min={1}
                max={60}
                value={tier.marginPct}
                onChange={(event) => onChange(tiers.map((item, itemIndex) =>
                  itemIndex === index ? { ...item, marginPct: Number(event.target.value) } : item
                ))}
                style={{ ...inputStyle, width: "100%" }}
              />
            </label>
          </div>
        );
      })}
      <p style={{ color: C.muted, margin: 0, fontSize: "0.85rem" }}>{sourceSymbol} Amazon maliyeti</p>
      {tierError && (
        <p role="alert" aria-live="polite" style={{ color: C.warning, margin: 0 }}>
          İlk sınır 0&apos;dan büyük olmalı, sınırlar artmalı ve son kademe sınırsız olmalı; kâr %1–60 arasında olmalı.
        </p>
      )}
    </div>
  );
}
