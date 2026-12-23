// Ürün Deposu sayfasının ortak görünüm parçaları. Renkler lean-theme.css belirteçlerinden gelir (açık + koyu tema).

import type { CSSProperties, ReactNode } from "react";
import { C } from "../auto-upload/styles";

const tint = (pct: number, base: string) => `color-mix(in srgb, var(--octo, #58a6ff) ${pct}%, ${base})`;

export const panelStyle: CSSProperties = {
  background: `linear-gradient(to bottom right, ${tint(14, C.card)}, ${tint(4, C.card)} 50%, ${C.card})`,
  border: `1px solid ${tint(28, "transparent")}`,
  borderRadius: 22,
  padding: 20,
  marginBottom: 20,
  minWidth: 0,
};

export const innerStyle: CSSProperties = {
  background: C.bg,
  border: `1px solid ${tint(18, "transparent")}`,
  borderRadius: 16,
  padding: 14,
  minWidth: 0,
};

/** Sayfadaki her ana kart: başlık solda, kısa bilgi/düğme sağda. */
export function Panel({ title, icon, right, children }: { title: string; icon?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <section style={panelStyle}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 14 }}>
        <h2 style={{ display: "flex", alignItems: "center", gap: 8, margin: 0, fontSize: 14, fontWeight: 600, color: C.text }}>
          {icon && <span style={{ color: C.accent, display: "inline-flex" }}>{icon}</span>}
          {title}
        </h2>
        {right && <div style={{ fontSize: 13, color: C.muted }}>{right}</div>}
      </div>
      {children}
    </section>
  );
}

/** Kart içi koyu kutu. */
export function Inner({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <div style={{ ...innerStyle, ...style }}>{children}</div>;
}

/** BÜYÜK HARF bölüm etiketi. */
export function Label({ children }: { children: ReactNode }) {
  return <p style={{ margin: "0 0 8px", fontSize: 12, letterSpacing: "0.3px", color: C.muted }}>{children}</p>;
}

/** Tıklanmayan bilgi etiketi. */
export function Tag({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "good" }) {
  const good = tone === "good";
  return (
    <span
      style={{
        display: "inline-flex", alignItems: "center", borderRadius: 999, padding: "4px 10px", fontSize: 12,
        color: good ? C.success : C.text,
        background: good ? `color-mix(in srgb, ${C.success} 12%, transparent)` : C.bg,
        border: `1px solid ${good ? `color-mix(in srgb, ${C.success} 35%, transparent)` : tint(18, "transparent")}`,
      }}
    >
      {children}
    </span>
  );
}

/** Seçilebilir hap düğme. */
export function pillStyle(active: boolean): CSSProperties {
  return {
    minHeight: 40, borderRadius: 999, padding: "6px 14px", fontSize: 13, fontWeight: active ? 600 : 500, cursor: "pointer",
    color: active ? C.accent : C.text,
    background: active ? tint(18, C.card) : C.bg,
    border: `1px solid ${active ? C.accent2 : tint(18, "transparent")}`,
  };
}

/** Dolu ana düğme (Kaydet, Ara…). */
export const solidBtnStyle: CSSProperties = {
  minHeight: 40, borderRadius: 999, padding: "8px 16px", border: 0, fontSize: 14, fontWeight: 600, cursor: "pointer",
  display: "inline-flex", alignItems: "center", gap: 6,
  background: C.accent2, color: "var(--on-accent, #000)",
};

/** İnce ilerleme/dağılım çubuğu. */
export function Bar({ pct, warn = false, label }: { pct: number; warn?: boolean; label: string }) {
  const value = Math.min(100, Math.max(0, pct));
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}
      style={{ flex: 1, height: 6, borderRadius: 6, background: tint(14, "transparent"), overflow: "hidden" }}>
      <div style={{ width: `${value}%`, height: "100%", borderRadius: 6, background: warn ? C.warning : C.accent2 }} />
    </div>
  );
}
