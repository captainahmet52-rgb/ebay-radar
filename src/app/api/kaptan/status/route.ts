// GET /api/kaptan/status — Kaptan Paneli üst şeridi: bot nabzı, iş sayıları, eklenti özeti.
// Para bilgisi (bu ay ödenen fark) yalnız admin'e döner.
import { NextResponse } from "next/server";
import { requireKaptan } from "@/lib/kaptan/access";
import { absorbedThisMonth, chargeDueSummary, kaptanCounts } from "@/lib/kaptan/orders";
import { getOps, OPS_KEYS, type BotHeartbeat } from "@/lib/ops/settings";
import { scannerSummary } from "@/lib/scanner/agents";

const BOT_DOWN_MS = 15 * 60_000;

export const GET = requireKaptan(async (_req, { role }) => {
  const [counts, hb, scanners] = await Promise.all([
    kaptanCounts(),
    getOps<BotHeartbeat | null>(OPS_KEYS.botHeartbeat, null),
    scannerSummary(),
  ]);
  const lastSeen = hb?.at ? new Date(hb.at) : null;
  return NextResponse.json({
    role,
    counts,
    bot: {
      lastSeenAt: lastSeen,
      online: Boolean(lastSeen && Date.now() - lastSeen.getTime() < BOT_DOWN_MS),
      busy: hb?.busy ?? false,
      version: hb?.version ?? null,
    },
    scanners,
    absorbed: role === "admin" ? await absorbedThisMonth() : null,
    // Verilmiş ama bakiye yetmediği için çekilemeyen tutar — yalnız admin
    chargeDue: role === "admin" ? await chargeDueSummary() : null,
  });
});
