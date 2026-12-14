// Sayfanın MEVCUT görünümü (inline stil sabitleri) — yeniden tasarım yok, yalnız tek yerde toplandı.

export const C = {
  bg:      "#0d1117",
  card:    "#161b22",
  border:  "#30363d",
  text:    "#f0f6fc",
  muted:   "#8b949e",
  accent:  "#00ffcc",
  accent2: "#58a6ff",
  success: "#3ddc84",
  warning: "#f0a500",
  danger:  "#ff6b6b",
};

export const inputStyle: React.CSSProperties = {
  background: C.bg,
  color: C.text,
  border: `1px solid ${C.border}`,
  borderRadius: 6,
  padding: "6px 10px",
  fontSize: "0.85rem",
  width: "100%",
  minWidth: 0,
  outline: "none",
};

export const selectStyle: React.CSSProperties = {
  ...inputStyle,
  cursor: "pointer",
};

export const cardStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.02)",
  border: `1px solid ${C.border}`,
  borderRadius: 10,
  padding: "1rem",
  marginBottom: "0.75rem",
};

/** Ana buton (eski "Kaydet" butonunun görünümü). */
export const primaryBtnStyle: React.CSSProperties = {
  background: C.accent2,
  border: "none",
  color: "#000",
  borderRadius: 8,
  padding: "6px 14px",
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
  color: C.success,
  borderRadius: 8,
  padding: "6px 14px",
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
    background: active ? "rgba(0,255,204,0.12)" : C.bg,
    color: active ? C.accent : C.text,
    border: `1px solid ${active ? C.accent : C.border}`,
    borderRadius: 8,
    padding: "8px 10px",
    fontSize: "0.82rem",
    fontWeight: active ? 700 : 500,
    cursor: "pointer",
  };
}

export function SectionTitle({ icon, text }: { icon?: React.ReactNode; text: string }) {
  return (
    <h6 style={{ color: C.text, fontWeight: 700, marginBottom: "0.75rem", fontSize: "0.95rem", display: "flex", alignItems: "center", gap: 6 }}>
      {icon && <span style={{ color: C.accent }}>{icon}</span>}
      {text}
    </h6>
  );
}

export function FieldLabel({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} style={{ fontSize: "0.75rem", color: C.muted, textTransform: "uppercase", letterSpacing: "0.5px", display: "block", marginBottom: 4 }}>
      {children}
    </label>
  );
}

export function Hint({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: "0.75rem", color: C.muted, marginTop: 4 }}>{children}</div>;
}

/** Kart içi kısa durum satırı ("Kaydedildi ✓" / hata). */
export function SaveNote({ note }: { note: { text: string; ok: boolean } | null }) {
  return (
    <div role="status" aria-live="polite" style={{ fontSize: "0.78rem", minHeight: 18, marginTop: 6, color: note?.ok ? C.success : C.danger }}>
      {note?.text ?? ""}
    </div>
  );
}
