"use client";

// 1) Otomasyon kartının başı: Başlat/Durdur düğmesi + gerçek ayarlardan üretilen düz durum cümlesi.

import { useState } from "react";
import { heroStatusTr } from "@/lib/auto-upload-view";
import { PlayFill, Power } from "./icons";
import type { ActionResult } from "./use-settings";
import type { Settings, UploadLog } from "./types";
import { C, SaveNote, outlineBtnStyle } from "./styles";

interface Props {
  settings: Settings;
  lastLog: UploadLog | null;
  onToggle: (enabled: boolean) => Promise<ActionResult>;
  onRunNow: () => Promise<ActionResult>;
}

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
    <section aria-label="Otomasyon durumu" style={{ padding: "4px 0 12px" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <p style={{ margin: 0, flex: "1 1 240px", fontSize: 13, color: C.text, lineHeight: 1.5 }}>{status}</p>
        <button
          type="button"
          onClick={() => act("toggle")}
          disabled={busy !== null}
          aria-pressed={enabled}
          style={{
            minHeight: 40,
            borderRadius: 999,
            padding: "6px 14px",
            fontSize: 13,
            fontWeight: 600,
            cursor: busy ? "default" : "pointer",
            opacity: busy ? 0.6 : 1,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            border: `1px solid ${C.success}`,
            background: "transparent",
            color: C.success,
          }}
        >
          <Power /> {busy === "toggle" ? "Kaydediliyor..." : enabled ? "Durdur" : "Otomasyonu başlat"}
        </button>
      </div>

      <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <button type="button" onClick={() => act("run")} disabled={busy !== null} style={{ ...outlineBtnStyle, opacity: busy ? 0.6 : 1 }}>
          <PlayFill /> {busy === "run" ? "Çalışıyor..." : "Şimdi çalıştır"}
        </button>
        <SaveNote note={note} />
      </div>
    </section>
  );
}
