// Admin: partner çekim talepleri. PATCH ile Ödendi / Reddet (para elle havale edilir).
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { decidePayout } from "@/lib/partner/commission";
import { failure, NO_STORE, zodMessage } from "@/lib/partner/http";
import { num, round2 } from "@/lib/partner/money";

const RECENT_DECIDED = 30;

/** Bekleyen talepler (hepsi) + son karara bağlananlar; partner e-postası admin'e açık. */
export const GET = requireAdmin(async () => {
  try {
    const [open, decided] = await Promise.all([
      prisma.partnerPayout.findMany({ where: { status: "requested" }, orderBy: { requestedAt: "asc" }, take: 200 }),
      prisma.partnerPayout.findMany({ where: { status: { not: "requested" } }, orderBy: { decidedAt: "desc" }, take: RECENT_DECIDED }),
    ]);
    const rows = [...open, ...decided];
    const users = await prisma.user.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.partnerId))] } },
      select: { id: true, email: true },
    });
    const emails = new Map(users.map((u) => [u.id, u.email]));
    const data = rows.map((p) => ({
      id: p.id,
      partnerEmail: emails.get(p.partnerId) ?? "—",
      amountUsd: round2(num(p.amountUsd)),
      payoutInfo: p.payoutInfo,
      note: p.note,
      status: p.status,
      adminNote: p.adminNote,
      requestedAt: p.requestedAt.toISOString(),
      decidedAt: p.decidedAt?.toISOString() ?? null,
    }));
    return NextResponse.json({ data }, { headers: NO_STORE });
  } catch (err) {
    return failure("admin partner-payouts GET", err);
  }
});

const PatchSchema = z.object({
  payoutId: z.string().min(1),
  decision: z.enum(["paid", "rejected"]),
  adminNote: z.string().trim().max(300, "Not en fazla 300 karakter").optional(),
});

export const PATCH = requireAdmin(async (req) => {
  const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  try {
    await decidePayout(parsed.data.payoutId, parsed.data.decision, parsed.data.adminNote);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return failure("admin partner-payouts PATCH", err);
  }
});
