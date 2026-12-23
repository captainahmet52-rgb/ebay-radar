"use client";

import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import { Inner, Label } from "./ui";
import { RotationHistory } from "../health/rotation-history";
import { RotationPanel } from "../health/rotation-panel";
import type { HealthDetail } from "../health/types";
import { C, cardStyle } from "../auto-upload/styles";

export function RotationSection({ accountId }: { accountId: string | null }) {
  const { data, error, isLoading, mutate } = useSWR<{ data: HealthDetail }>(accountId ? `/api/health/${accountId}` : null, fetcher);
  if (!accountId) return null;
  const detail = data?.data;

  return <section style={cardStyle} aria-label="Rotasyon">
    <p style={{ margin: "0 0 12px", fontSize: 13, color: C.muted }}><strong style={{ color: C.text }}>Rotasyon</strong> ölü ilanı kapat, yeniye yer aç</p>
    {isLoading && <Inner>Rotasyon bilgisi yükleniyor…</Inner>}
    {error && <Inner style={{ color: C.danger }}>Rotasyon bilgisi alınamadı. Lütfen yeniden dene.</Inner>}
    {detail?.needsReconnect && <Inner style={{ color: C.warning, marginBottom: 10 }}>Mağaza bağlantısını yenilemek için <a href="/dashboard/health" style={{ color: C.accent }}>Hesap Kalkanı sayfasını aç</a>.</Inner>}
    {detail && <>
      <RotationPanel accountId={accountId} rotation={detail.rotation} disabled={detail.needsReconnect} onChanged={() => void mutate()} />
      <div style={{ marginTop: 16 }}><Label>ROTASYON GEÇMİŞİ</Label><RotationHistory accountId={accountId} /></div>
    </>}
  </section>;
}
