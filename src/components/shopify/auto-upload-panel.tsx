"use client";

import { useState } from "react";
import { Sparkles, Loader2 } from "lucide-react";
import { SHOPIFY_ACCENT } from "@/components/shopify/shared";
import { AUTO_UPLOAD_BOUNDS } from "@/lib/shopify/auto-upload";

export interface AutoUploadSettings {
  autoUploadEnabled: boolean;
  autoUploadDailyLimit: number;
  autoUploadMinOrders: number;
  autoUploadMinRating: number;
  autoUploadMaxCostUsd: number;
  autoUploadLastRunAt: string | null;
  autoUploadLastResult: string | null;
}

type RuleKey = "autoUploadDailyLimit" | "autoUploadMinOrders" | "autoUploadMinRating" | "autoUploadMaxCostUsd";

const RULES: Array<{ key: RuleKey; label: string; bounds: { min: number; max: number }; step: number; prefix?: string }> = [
  { key: "autoUploadDailyLimit", label: "Günde en fazla", bounds: AUTO_UPLOAD_BOUNDS.dailyLimit, step: 1 },
  { key: "autoUploadMinOrders", label: "En az satış", bounds: AUTO_UPLOAD_BOUNDS.minOrders, step: 10 },
  { key: "autoUploadMinRating", label: "En az puan", bounds: AUTO_UPLOAD_BOUNDS.minRating, step: 0.1 },
  { key: "autoUploadMaxCostUsd", label: "Maliyet en fazla", bounds: AUTO_UPLOAD_BOUNDS.maxCostUsd, step: 1, prefix: "$" },
];

/**
 * Otomatik ürün akışı: açıkken depodaki (Radar) uygun ürünler 3 saatte bir mağazaya
 * kendiliğinden yüklenir. Kurallar: günlük adet, AliExpress satış/puan, maliyet tavanı.
 */
export function AutoUploadPanel({
  accountId,
  settings,
  onChange,
}: {
  accountId: string;
  settings: AutoUploadSettings;
  onChange: () => void;
}) {
  const [draft, setDraft] = useState<Record<RuleKey, string>>(() => ({
    autoUploadDailyLimit: String(settings.autoUploadDailyLimit),
    autoUploadMinOrders: String(settings.autoUploadMinOrders),
    autoUploadMinRating: String(settings.autoUploadMinRating),
    autoUploadMaxCostUsd: String(settings.autoUploadMaxCostUsd),
  }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);
  const enabled = settings.autoUploadEnabled;

  async function save(body: Record<string, unknown>) {
    setBusy(true); setErr(""); setSaved(false);
    try {
      const res = await fetch(`/api/shopify/accounts/${accountId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(j.error ?? "Kaydedilemedi — tekrar dene"); return; }
      setSaved(true);
      onChange();
    } catch {
      setErr("Bağlantı hatası — tekrar dene");
    } finally {
      setBusy(false);
    }
  }

  function saveRules() {
    const body: Record<string, number> = {};
    for (const r of RULES) {
      const n = Number(draft[r.key]);
      if (!Number.isFinite(n) || n < r.bounds.min || n > r.bounds.max) {
        setErr(`${r.label}: ${r.bounds.min} ile ${r.bounds.max} arasında olmalı`);
        return;
      }
      body[r.key] = r.key === "autoUploadDailyLimit" || r.key === "autoUploadMinOrders" ? Math.round(n) : n;
    }
    void save(body);
  }

  function toggle() {
    const next = !enabled;
    if (next && !confirm(
      "Otomatik ürün akışı açılsın mı?\n\nDepoya düşen ürünlerden kurallarına uyanlar 3 saatte bir mağazana " +
      `kendiliğinden yüklenir (günde en fazla ${settings.autoUploadDailyLimit}). Paket ürün limitin asla aşılmaz. ` +
      "İstediğin an kapatabilirsin; yüklenen ürünler mağazada kalır."
    )) return;
    void save({ autoUploadEnabled: next });
  }

  return (
    <div className="mt-4 pt-4 border-t border-white/5">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold flex items-center gap-2">
            <Sparkles className="h-4 w-4" style={{ color: SHOPIFY_ACCENT }} /> Otomatik ürün akışı
          </p>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
            {enabled
              ? "Açık — kurallarına uyan yeni ürünler 3 saatte bir mağazana yükleniyor."
              : "Kapalı — ürünleri depodan sen seçiyorsun. Açarsan uygun ürünler kendiliğinden eklenir."}
          </p>
        </div>
        <button
          onClick={toggle}
          disabled={busy}
          role="switch"
          aria-checked={enabled}
          aria-label="Otomatik ürün akışı"
          className="relative w-11 h-6 rounded-full flex-shrink-0 transition-colors disabled:opacity-50"
          style={{ background: enabled ? SHOPIFY_ACCENT : "rgba(255,255,255,0.1)" }}
        >
          <span
            className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform"
            style={{ transform: enabled ? "translateX(20px)" : "translateX(0)" }}
          />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
        {RULES.map((r) => (
          <label key={r.key} className="text-[11px] text-slate-500">
            {r.label}
            <div className="mt-1 flex items-center rounded-lg bg-white/5 border border-white/10 px-2">
              {r.prefix && <span className="text-slate-500 text-xs">{r.prefix}</span>}
              <input
                type="number"
                inputMode="decimal"
                min={r.bounds.min}
                max={r.bounds.max}
                step={r.step}
                value={draft[r.key]}
                onChange={(e) => { setDraft((d) => ({ ...d, [r.key]: e.target.value })); setSaved(false); }}
                className="w-full bg-transparent py-1.5 text-xs text-white outline-none"
              />
            </div>
          </label>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-3">
        <button
          onClick={saveRules}
          disabled={busy}
          className="text-xs font-bold rounded-lg px-3 py-2.5 sm:py-1.5 bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-50 inline-flex items-center gap-1.5"
        >
          {busy && <Loader2 className="h-3 w-3 animate-spin" />} Kuralları kaydet
        </button>
        {saved && <span className="text-[11px] text-emerald-400">Kaydedildi</span>}
      </div>

      {settings.autoUploadLastRunAt && (
        <p className="text-[11px] text-slate-500 mt-2">
          Son tur {new Date(settings.autoUploadLastRunAt).toLocaleString("tr-TR")}:{" "}
          {settings.autoUploadLastResult ?? "—"}
        </p>
      )}
      {err && <p className="text-xs text-red-400 mt-2">{err}</p>}
    </div>
  );
}
