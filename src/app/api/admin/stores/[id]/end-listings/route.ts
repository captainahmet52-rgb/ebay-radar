// POST /api/admin/stores/:id/end-listings — ADMIN: bir mağazanın sistemimizin oluşturduğu
// ilanlarını eBay'de sonlandır (oversell-güvenli) ve DB satırlarını sil. Body: { confirm:true, limit? }
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { consumeOnce } from "@/lib/rate-limit";
import { runBatched } from "@/lib/batch";
import { endAndDeleteListing } from "@/lib/listings/end-and-delete";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 200;
const CONCURRENCY = 3;
const LOCK_MS = 120_000;
const MAX_ERRORS = 20;

export const POST = requireAdmin(async (req, { params }) => {
  try {
    const { id } = await params;

    let body: { confirm?: unknown; limit?: unknown } = {};
    try {
      body = (await req.json()) as typeof body;
    } catch {
      body = {};
    }
    if (body.confirm !== true) {
      return NextResponse.json({ error: "Onay gerekli (confirm:true)" }, { status: 400 });
    }
    const rawLimit = typeof body.limit === "number" && Number.isFinite(body.limit) ? Math.floor(body.limit) : DEFAULT_LIMIT;
    const limit = Math.min(Math.max(rawLimit, 1), MAX_LIMIT);

    const account = await prisma.ebayAccount.findUnique({ where: { id }, select: { id: true } });
    if (!account) return NextResponse.json({ error: "eBay hesabı bulunamadı" }, { status: 404 });

    if (!(await consumeOnce(`admin-end-listings:${id}`, LOCK_MS))) {
      return NextResponse.json({ error: "İşlem zaten sürüyor" }, { status: 429 });
    }

    const where = { ebayAccountId: id, status: { not: "ended" } };
    const listings = await prisma.listing.findMany({
      where,
      take: limit,
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        ebayListingId: true,
        ebaySku: true,
        ebayOfferId: true,
        ebayAccountId: true,
        product: { select: { asin: true } },
      },
    });

    const outcomes = await runBatched(listings, CONCURRENCY, async (l) => {
      try {
        const r = await endAndDeleteListing(l);
        return r.ok ? { id: l.id, ok: true as const, endedOnEbay: r.endedOnEbay } : { id: l.id, ok: false as const, error: r.error };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { id: l.id, ok: false as const, error: msg.slice(0, 200) };
      }
    });

    const failed = outcomes.filter((o) => !o.ok);
    const deleted = outcomes.length - failed.length;
    const ended = outcomes.filter((o) => o.ok && o.endedOnEbay).length;
    const remaining = await prisma.listing.count({ where });

    return NextResponse.json({
      data: {
        attempted: listings.length,
        ended,
        deleted,
        failed: failed.length,
        errors: failed.slice(0, MAX_ERRORS).map((o) => ({ id: o.id, error: o.ok ? "" : o.error })),
        remaining,
      },
    });
  } catch (err) {
    console.error("[admin/stores/:id/end-listings POST]", err instanceof Error ? err.message : "hata");
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
