import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { approveListings, listPendingApprovals, rejectListings } from "@/lib/ebay/upload-approval";
import { MAX_APPROVAL_BATCH } from "@/lib/ebay/upload-strategy";

const querySchema = z.object({
  ebayAccountId: z.string().min(1).max(100).optional(),
  cursor: z.string().min(1).max(100).optional(),
  take: z.coerce.number().int().min(1).max(100).optional(),
});

const bodySchema = z.object({
  action: z.enum(["approve", "reject"]),
  ids: z.array(z.string().min(1).max(100)).min(1).max(MAX_APPROVAL_BATCH),
});

/** GET /api/auto-upload/approvals — onay bekleyen ilanlar (cursor sayfalı) + mağaza başına sayaç. */
export const GET = requireAuth(async (req, { userId }) => {
  try {
    const sp = new URL(req.url).searchParams;
    const parsed = querySchema.safeParse({
      ebayAccountId: sp.get("ebayAccountId") ?? undefined,
      cursor: sp.get("cursor") ?? undefined,
      take: sp.get("take") ?? undefined,
    });
    if (!parsed.success) return NextResponse.json({ error: "Geçersiz sorgu" }, { status: 400 });
    return NextResponse.json({ data: await listPendingApprovals(userId, parsed.data) });
  } catch (err) {
    console.error("[auto-upload/approvals GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});

/**
 * POST /api/auto-upload/approvals { action: "approve" | "reject", ids: [...≤200] }
 * Yalnız kullanıcının KENDİ bekleyen ilanları işlenir (sahiplik sorguda).
 */
export const POST = requireAuth(async (req, { userId }) => {
  try {
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: `1–${MAX_APPROVAL_BATCH} ilan seçip geçerli bir işlem gönderin` }, { status: 400 });
    }
    const { action, ids } = parsed.data;
    if (action === "approve") {
      return NextResponse.json({ ok: true, ...(await approveListings(userId, ids)) });
    }
    return NextResponse.json({ ok: true, ...(await rejectListings(userId, ids)) });
  } catch (err) {
    console.error("[auto-upload/approvals POST]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
