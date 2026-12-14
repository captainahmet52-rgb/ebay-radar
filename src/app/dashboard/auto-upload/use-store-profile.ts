"use client";

// Seçili mağazanın yükleme profili (GET/PATCH /api/ebay/accounts/[id]/upload-plan):
// fiyat sırası, onay modu, otomatik artış, Hesap Kalkanı, mağaza paketi bilgisi.

import { useCallback } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import type { UploadProfileView } from "@/lib/ebay/upload-profile";
import type { ActionResult } from "./use-settings";

export type ProfilePatch = Record<string, unknown>;

/** Mağaza profili PATCH'i (günlük limit dahil). Hata mesajı Türkçe döner. */
export async function patchStorePlan(accountId: string, patch: ProfilePatch): Promise<ActionResult> {
  try {
    const res = await fetch(`/api/ebay/accounts/${accountId}/upload-plan`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, message: j.error ?? "Kaydedilemedi" };
    return { ok: true, message: "Kaydedildi ✓" };
  } catch {
    return { ok: false, message: "Bağlantı hatası — tekrar dene" };
  }
}

export function useStoreProfile(accountId: string | null) {
  const { data, error, mutate } = useSWR<{ data: UploadProfileView }>(
    accountId ? `/api/ebay/accounts/${accountId}/upload-plan` : null,
    fetcher,
    { revalidateOnFocus: false }
  );

  const save = useCallback(
    async (patch: ProfilePatch): Promise<ActionResult> => {
      if (!accountId) return { ok: false, message: "Mağaza seçili değil" };
      const r = await patchStorePlan(accountId, patch);
      if (r.ok) await mutate();
      return r;
    },
    [accountId, mutate]
  );

  return { view: data?.data ?? null, error: error as Error | undefined, save, reload: mutate };
}
