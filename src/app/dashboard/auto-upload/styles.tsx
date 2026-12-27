// Sayfanın inline stil sabitleri tek yerde. Renkler panel tema belirteçlerine bağlı (lean-theme.css);
// var(--x, #eski) biçimi: belirteç yoksa eski değer geçerli olur.

export const C = {
  bg:      "var(--field, #0d1117)",
  card:    "var(--surface, #161b22)",
  border:  "var(--bd1, #30363d)",
  text:    "var(--txt, #f0f6fc)",
  muted:   "var(--muted, #8b949e)",
  accent:  "var(--octo-700, #00ffcc)",
  accent2: "var(--octo, #58a6ff)",
  success: "var(--tag-700, #3ddc84)",
  warning: "var(--cap-700, #f0a500)",
  danger:  "var(--rose-700, #ff6b6b)",
};

export const inputStyle: React.CSSProperties = {
  background: C.bg,
  color: C.text,
  border: `1px solid ${C.border}`,
  borderRadius: 12,
  minHeight: 40,
  padding: "8px 12px",
  fontSize: "0.875rem",
  width: "100%",
  minWidth: 0,
};

export const selectStyle: React.CSSProperties = {
  ...inputStyle,
  cursor: "pointer",
};

/** "Otomasyon" kartının bir bölümü (Ürün Deposu sayfası); üst çizgi bölümleri ayırır. */
export const cardStyle: React.CSSProperties = {
  background: "color-mix(in srgb, var(--octo, #58a6ff) 9%, transparent)",
  borderRadius: 20,
  padding: 16,
  marginBottom: 12,
  minWidth: 0,
};

/** Ana buton (eski "Kaydet" butonunun görünümü). */
export const primaryBtnStyle: React.CSSProperties = {
  background: "var(--vurgu, var(--octo))",
  border: "none",
  color: "var(--vurgu-yazi, #fff)",
  borderRadius: 999,
  minHeight: 40,
  padding: "8px 18px",
  fontSize: "0.85rem",
  fontWeight: 700,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
};

/** İkincil buton (eski "Şimdi Çalıştır" butonunun görünümü). */
export const outlineBtnStyle: React.CSSProperties = {
  background: "transparent",
  border: `1px solid ${C.success}`,
  color: C.text,
  borderRadius: 999,
  minHeight: 40,
  padding: "8px 18px",
  fontSize: "0.85rem",
  fontWeight: 600,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
};

/** Segmentli seçim düğmesi; seçili olan eski kartlardaki vurgu rengini kullanır. */
export function segBtnStyle(active: boolean): React.CSSProperties {
  return {
    flex: "1 1 120px",
    background: active ? "var(--vurgu, var(--octo))" : C.bg,
    color: active ? "var(--vurgu-yazi, #fff)" : C.text,
    border: `1.5px solid ${active ? "transparent" : C.border}`,
    borderRadius: 999,
    minHeight: 40,
    padding: "8px 14px",
    fontSize: "0.82rem",
    fontWeight: active ? 700 : 500,
    cursor: "pointer",
  };
}

export function SectionTitle({ icon, text }: { icon?: React.ReactNode; text: string }) {
  return (
    <h6 style={{ color: C.text, fontWeight: 700, marginBottom: "0.8rem", fontSize: "1rem", display: "flex", alignItems: "center", gap: 6 }}>
      {icon && <span style={{ color: C.accent }}>{icon}</span>}
      {text}
    </h6>
  );
}

export function FieldLabel({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} style={{ fontSize: "0.8rem", color: C.muted, textTransform: "uppercase", letterSpacing: "0.5px", display: "block", marginBottom: 4 }}>
      {children}
    </label>
  );
}

export function Hint({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: "0.8rem", color: C.muted, marginTop: 4 }}>{children}</div>;
}

/** Kart içi kısa durum satırı ("Kaydedildi ✓" / hata). */
export function SaveNote({ note }: { note: { text: string; ok: boolean } | null }) {
  return (
    <div role="status" aria-live="polite" style={{ fontSize: "0.78rem", minHeight: 18, marginTop: 6, color: note?.ok ? C.success : C.danger }}>
      {note?.text ?? ""}
    </div>
  );
}
