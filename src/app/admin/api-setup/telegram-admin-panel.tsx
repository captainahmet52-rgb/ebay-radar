"use client";

// Admin: iki Telegram botunun webhook'unu kur + sahibin kendi hesabını ekip botuna bağla
// (tüm hata/olay bildirimleri sahibe ekip botundan gelir).
import { useState } from "react";
import { TelegramConnect } from "@/components/telegram-connect";

type Bot = "customer" | "ops";

const BUTTONS: { bot: Bot; label: string }[] = [
  { bot: "customer", label: "Müşteri botu webhook'unu kur" },
  { bot: "ops", label: "Ekip botu webhook'unu kur" },
];

const boxStyle = { background: "rgba(255,255,255,0.02)", border: "1px solid #30363d", borderRadius: 12, padding: "1.1rem", marginBottom: "1rem" } as const;
const btnStyle = { background: "#238636", color: "#fff", border: "1px solid #2ea043", borderRadius: 8, padding: "6px 12px", fontSize: "0.8rem", cursor: "pointer" } as const;

export function TelegramAdminPanel() {
  const [busy, setBusy] = useState<Bot | null>(null);
  const [result, setResult] = useState<Partial<Record<Bot, { ok: boolean; text: string }>>>({});

  async function setup(bot: Bot) {
    setBusy(bot);
    try {
      const res = await fetch("/api/admin/telegram/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bot }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setResult((r) => ({ ...r, [bot]: res.ok ? { ok: true, text: "Webhook kuruldu ✓" } : { ok: false, text: j.error ?? "Kurulamadı" } }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div style={boxStyle}>
      <h2 style={{ fontSize: "1rem", fontWeight: 700, margin: "0 0 4px" }}>Telegram botları</h2>
      <p style={{ color: "#8b949e", fontSize: "0.78rem", margin: "0 0 0.75rem" }}>
        Env değişkenlerini girip yeniden yayınladıktan sonra her bot için bir kez webhook&apos;u kur. Müşteri botu müşterilere, ekip botu
        Kaptan / partner / sana (acil uyarılar, hatalar, satışlar) yazar.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 8 }}>
        {BUTTONS.map((b) => (
          <div key={b.bot}>
            <button style={btnStyle} disabled={busy !== null} onClick={() => void setup(b.bot)}>
              {busy === b.bot ? "Kuruluyor…" : b.label}
            </button>
            {result[b.bot] && (
              <span style={{ marginLeft: 8, fontSize: "0.75rem", color: result[b.bot]?.ok ? "#3fb950" : "#f85149" }}>{result[b.bot]?.text}</span>
            )}
          </div>
        ))}
      </div>
      <p style={{ color: "#c9d1d9", fontSize: "0.82rem", margin: "0.75rem 0 0.5rem" }}>
        Sahip bildirimleri için kendi hesabını ekip botuna bağla:
      </p>
      <TelegramConnect bot="ops" testEndpoint="/api/kaptan/telegram-test" />
    </div>
  );
}
