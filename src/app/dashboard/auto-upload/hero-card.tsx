"use client";

// 1) Otomasyon kartının başı: Başlat/Durdur düğmesi + gerçek ayarlardan üretilen düz durum cümlesi.

import { useState } from "react";
import { heroStatusTr } from "@/lib/auto-upload-view";
import { PlayFill, Power } from "./icons";
import type { ActionResult } from "./use-settings";
import type { Settings, UploadLog } from "./types";
import { SaveNote, outlineBtnStyle } from "./styles";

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
    <section className={enabled ? "ln-oto-durum ln-acik" : "ln-oto-durum"} aria-label="Otomasyon durumu">
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <p style={{ margin: 0, flex: "1 1 240px", fontSize: 16, fontWeight: 700, lineHeight: 1.5 }}>{status}</p>
        <button
          type="button"
          onClick={() => act("toggle")}
          disabled={busy !== null}
          aria-pressed={enabled}
          style={{
            minHeight: 48,
            borderRadius: 999,
            padding: "10px 22px",
            fontSize: 15,
            fontWeight: 800,
            cursor: busy ? "default" : "pointer",
            opacity: busy ? 0.6 : 1,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            border: 0,
            background: enabled ? "#fff" : "var(--vurgu, var(--octo))",
            color: enabled ? "#1B1340" : "var(--vurgu-yazi, #fff)",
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
