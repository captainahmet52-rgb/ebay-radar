import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { closeDuplicates, findDuplicateGroups, MAX_CLOSE } from "@/lib/ebay/duplicates";

const PAGE_SIZE = 20;

const bodySchema = z.object({
  keepId: z.string().min(1),
  closeIds: z.array(z.string().min(1)).min(1).max(MAX_CLOSE),
});

export const GET = requireAuth(async (req, { userId }) => {
  try {
    const page = Math.max(1, Math.floor(Number(new URL(req.url).searchParams.get("page"))) || 1);
    const { groups, total } = await findDuplicateGroups(userId, page, PAGE_SIZE);
    return NextResponse.json({ data: groups, meta: { page, total, totalPages: Math.ceil(total / PAGE_SIZE) } });
  } catch (err) {
    console.error("[listings/duplicates GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});

export const POST = requireAuth(async (req, { userId }) => {
  try {
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Geçersiz veri" }, { status: 400 });
    const result = await closeDuplicates(userId, parsed.data.keepId, parsed.data.closeIds);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    if (result.closed.length === 0) {
      return NextResponse.json({ error: "eBay'de kapatılamadı, ilan hâlâ satışta. Tekrar dene, yine olmazsa eBay'den kapat." }, { status: 502 });
    }
    return NextResponse.json({ data: { closed: result.closed.length, failed: result.failed.length } });
  } catch (err) {
    console.error("[listings/duplicates POST]", err);
    return NextResponse.json({ error: "Kapatma tamamlanamadı. Sayfayı yenileyip kontrol et." }, { status: 500 });
  }
});
