"use client";

// Kullanıcı seviyesi ayarlar (GET/PATCH /api/auto-upload/settings) + yükleme geçmişi + "Şimdi çalıştır".
// `saved` sunucudaki değer, `draft` ekrandaki değerdir. Kart başına kayıt: yalnız o kartın alanları
// `saved` üstüne bindirilip gönderilir — başka kartta yarım kalmış düzenleme yanlışlıkla kaydedilmez.

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_SETTINGS, type Settings, type UploadLog } from "./types";

export interface ActionResult {
  ok: boolean;
  message: string;
}

const HISTORY_REFRESH_DELAY_MS = 1500;

export function useAutoUploadSettings() {
  const [saved, setSaved] = useState<Settings>(DEFAULT_SETTINGS);
  const [draft, setDraft] = useState<Settings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [logs, setLogs] = useState<UploadLog[]>([]);
  const [logTotal, setLogTotal] = useState(0);

  const loadSettings = useCallback(async () => {
    const res = await fetch("/api/auto-upload/settings").catch(() => null);
    if (!res || !res.ok) {
      setLoadFailed(true);
      return;
    }
    const data = (await res.json()) as Partial<Settings>;
    setLoadFailed(false);
    setSaved((prev) => ({ ...prev, ...data }));
    setDraft((prev) => ({ ...prev, ...data }));
    setLoaded(true);
  }, []);

  const loadHistory = useCallback(async () => {
    const res = await fetch("/api/auto-upload/history");
    if (!res.ok) return;
    const data = await res.json();
    setLogs(data.logs ?? []);
    setLogTotal(data.total ?? 0);
  }, []);

  useEffect(() => {
    void loadSettings();
    void loadHistory();
  }, [loadSettings, loadHistory]);

  const set = useCallback(<K extends keyof Settings>(key: K, value: Settings[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }, []);

  /** Yalnız `overrides` alanlarını (yoksa ekrandaki `keys` değerlerini) kaydeder. */
  const save = useCallback(
    async (keys: (keyof Settings)[], overrides: Partial<Settings> = {}): Promise<ActionResult> => {
      const picked: Partial<Settings> = { ...overrides };
      for (const k of keys) if (!(k in picked)) (picked as Record<string, unknown>)[k] = draft[k];
      try {
        const res = await fetch("/api/auto-upload/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...saved, ...picked }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, message: body.error ?? "Kaydedilemedi — tekrar dene" };
        const fresh = (body.data ?? picked) as Partial<Settings>;
        setSaved((prev) => ({ ...prev, ...fresh }));
        setDraft((prev) => ({ ...prev, ...picked, ...fresh }));
        return { ok: true, message: "Kaydedildi ✓" };
      } catch {
        return { ok: false, message: "Bağlantı hatası — tekrar dene" };
      }
    },
    [draft, saved]
  );

  const runNow = useCallback(async (): Promise<ActionResult> => {
    try {
      const res = await fetch("/api/auto-upload/run", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, message: body.error ?? "Başlatılamadı" };
      // Sunucu "Şimdi çalıştır"da otomasyonu da açar; ekranı eşitle.
      await loadSettings();
      setTimeout(() => void loadHistory(), HISTORY_REFRESH_DELAY_MS);
      return { ok: true, message: body.message ?? "Başlatıldı" };
    } catch {
      return { ok: false, message: "Bağlantı hatası — tekrar dene" };
    }
  }, [loadHistory, loadSettings]);

  return { saved, draft, loaded, loadFailed, set, save, logs, logTotal, runNow };
}
