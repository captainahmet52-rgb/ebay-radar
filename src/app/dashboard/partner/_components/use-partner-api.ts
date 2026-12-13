"use client";

// Partner sayfaları için küçük veri çekme kancası + ortak biçimleyiciler.
import { useCallback, useEffect, useState } from "react";

export interface ApiState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

export function usePartnerApi<T>(url: string): ApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(url, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (!r.ok) throw new Error((j as { error?: string } | null)?.error ?? "Veri alınamadı");
        return j as T;
      })
      .then((j) => {
        if (!alive) return;
        setData(j);
        setError(null);
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : "Veri alınamadı");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [url, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload };
}

export async function sendJson(url: string, method: "POST" | "PATCH", body: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await r.json().catch(() => null)) as { error?: string } | null;
    return r.ok ? { ok: true } : { ok: false, error: j?.error ?? "İşlem başarısız" };
  } catch {
    return { ok: false, error: "Bağlantı hatası, tekrar dene" };
  }
}

export function fmtDate(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleDateString("tr-TR") : "—";
}
