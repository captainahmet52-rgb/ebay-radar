"use client";

// 1) Üst kart: tek büyük Başlat/Durdur düğmesi + gerçek ayarlardan üretilen düz durum cümlesi.

import { useState } from "react";
import { heroStatusTr } from "@/lib/auto-upload-view";
import { PlayFill, Power } from "./icons";
import type { ActionResult } from "./use-settings";
import type { Settings, UploadLog } from "./types";
import { C, SaveNote, cardStyle, outlineBtnStyle } from "./styles";

interface Props {
  settings: Settings;
  lastLog: UploadLog | null;
  onToggle: (enabled: boolean) => Promise<ActionResult>;
  onRunNow: () => Promise<ActionResult>;
}

const STEPS = ["Hedefi seç", "Kârı ayarla", "Başlat"];

export function HeroCard({ settings, lastLog, onToggle, onRunNow }: Props) {
  const [busy, setBusy] = useState<"toggle" | "run" | null>(null);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const enabled = settings.autoUploadEnabled;

  async function act(kind: "toggle" | "run") {
    if (kind === "run" && !confirm("Şimdi çalıştırılsın mı?")) return;
    setBusy(kind);
    setNote(null);
    const r = kind === "toggle" ? await onToggle(!enabled) : await onRunNow();
    setNote({ text: r.message, ok: r.ok });
    setBusy(null);
  }

  const status = heroStatusTr({
    enabled,
    schedule: settings.uploadSchedule,
    hour: settings.uploadScheduleHour,
    lastRun: lastLog,
  });

  return (
    <section
      aria-label="Otomasyon durumu"
      style={{
        ...cardStyle,
        padding: "1.25rem",
        background: enabled ? "rgba(0,255,204,0.06)" : "rgba(255,107,107,0.06)",
        border: `1px solid ${enabled ? "rgba(0,255,204,0.25)" : "rgba(255,107,107,0.25)"}`,
      }}
    >
      <ol style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", listStyle: "none", padding: 0, margin: "0 0 0.75rem", fontSize: "0.75rem", color: C.muted }}>
        {STEPS.map((s, i) => (
          <li key={s}>
            <span style={{ color: C.accent, fontWeight: 700 }}>{i + 1}</span> {s}
          </li>
        ))}
      </ol>

      <button
        type="button"
        onClick={() => act("toggle")}
        disabled={busy !== null}
        aria-pressed={enabled}
        style={{
          width: "100%",
          minHeight: 52,
          borderRadius: 10,
          fontSize: "1.05rem",
          fontWeight: 800,
          cursor: busy ? "default" : "pointer",
          opacity: busy ? 0.6 : 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          border: enabled ? `1px solid ${C.danger}` : "none",
          background: enabled ? "transparent" : C.accent2,
          color: enabled ? C.danger : "var(--on-accent, #000)",
        }}
      >
        <Power /> {busy === "toggle" ? "Kaydediliyor..." : enabled ? "Otomasyonu Durdur" : "Otomasyonu Başlat"}
      </button>

      <p style={{ margin: "0.75rem 0 0", fontSize: "0.9rem", color: C.text, lineHeight: 1.5 }}>{status}</p>

      <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <button type="button" onClick={() => act("run")} disabled={busy !== null} style={{ ...outlineBtnStyle, opacity: busy ? 0.6 : 1 }}>
          <PlayFill /> {busy === "run" ? "Çalışıyor..." : "Şimdi çalıştır"}
        </button>
        <SaveNote note={note} />
      </div>
    </section>
  );
}
