// POST {kind} — "yeniden kontrol et" (ilanlar / limit / paket), her tür mağaza başına GÜNDE 1 kez.
// GET — ilan kontrolünün son durumu. Sahiplik where'de userId ile.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { consumeOnce, releaseOnce } from "@/lib/rate-limit";
import { recheckLimits, recheckStoreTier, type RecheckResult } from "@/lib/ebay/account-recheck";
import { getListingRecheckStatus, startListingRecheck } from "@/lib/ebay/listing-recheck";

const DAY_MS = 24 * 60 * 60 * 1000;
const bodySchema = z.object({ kind: z.enum(["listings", "limits", "store"]) });
const NOT_FOUND = "eBay hesabı bulunamadı veya erişim yetkiniz yok";

function findOwned(id: string, userId: string) {
  return prisma.ebayAccount.findFirst({
    where: { id, userId },
    select: { id: true, needsReauth: true, oauthTokenEncrypted: true },
  });
}

async function runKind(kind: z.infer<typeof bodySchema>["kind"], userId: string, id: string): Promise<RecheckResult> {
  if (kind === "limits") return recheckLimits(id);
  if (kind === "store") return recheckStoreTier(id);
  const started = await startListingRecheck(userId, id);
  return { ok: started, message: started ? "Kontrol başladı." : "Kontrol zaten sürüyor." };
}

export const GET = requireAuth(async (_req, { userId, params }) => {
  try {
    const { id } = await params;
    if (!(await findOwned(id, userId))) return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
    return NextResponse.json({ listings: await getListingRecheckStatus(id) });
  } catch (err) {
    console.error("[ebay/accounts/:id/recheck GET]", err instanceof Error ? err.message : "hata");
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});

export const POST = requireAuth(async (req, { userId, params }) => {
  let lockKey: string | null = null;
  try {
    const { id } = await params;
    // Gövdesiz eski çağıran limit kontrolü ister
    const text = await req.text();
    let raw: unknown = { kind: "limits" };
    try {
      if (text) raw = JSON.parse(text);
    } catch {
      raw = null;
    }
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });

    const account = await findOwned(id, userId);
    if (!account) return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
    if (account.needsReauth || !account.oauthTokenEncrypted) {
      return NextResponse.json({ error: "Mağaza bağlantısı kopmuş. Önce mağazayı yeniden bağla." }, { status: 409 });
    }

    const key = `recheck-${parsed.data.kind}:${id}`;
    if (!(await consumeOnce(key, DAY_MS))) {
      return NextResponse.json({ error: "Bu kontrol için bugünkü hakkını kullandın. Yarın tekrar dene." }, { status: 429 });
    }
    lockKey = key;

    const result = await runKind(parsed.data.kind, userId, id);
    if (!result.ok) {
      await releaseOnce(key);
      return NextResponse.json({ error: result.message }, { status: 502 });
    }
    return NextResponse.json({ ok: true, message: result.message });
  } catch (err) {
    if (lockKey) await releaseOnce(lockKey);
    console.error("[ebay/accounts/:id/recheck POST]", err instanceof Error ? err.message : "hata");
    return NextResponse.json({ error: "eBay'den okunamadı. Hakkın yanmadı, biraz sonra tekrar dene." }, { status: 502 });
  }
});
