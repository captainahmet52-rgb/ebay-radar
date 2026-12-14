// Eklenti aramalarından (ScanRequest kind=keyword, done) depoyu doldurur.
// GET = kuru çalıştırma (hiçbir şey yazmaz), POST = ekler. Yalnız admin.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { applySeed, planSeed, type SeedPlan } from "@/lib/depot-seed-db";
import { SEED_DEFAULT_LIMIT, SEED_MAX_LIMIT } from "@/lib/depot-seed";

const LimitSchema = z.coerce.number().int().min(1).max(SEED_MAX_LIMIT);
const PostBodySchema = z.object({ limit: LimitSchema.optional() });

function publicPlan(plan: SeedPlan) {
  return { ...plan.counts, sample: plan.sample };
}

export const GET = requireAdmin(async (req) => {
  const raw = new URL(req.url).searchParams.get("limit");
  const parsed = LimitSchema.safeParse(raw ?? SEED_DEFAULT_LIMIT);
  if (!parsed.success) {
    return NextResponse.json({ error: `limit 1-${SEED_MAX_LIMIT} arası olmalı` }, { status: 400 });
  }
  return NextResponse.json(publicPlan(await planSeed(parsed.data)));
});

export const POST = requireAdmin(async (req) => {
  const parsed = PostBodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: `limit 1-${SEED_MAX_LIMIT} arası olmalı` }, { status: 400 });
  }
  const result = await applySeed(parsed.data.limit ?? SEED_DEFAULT_LIMIT);
  const c = result.counts;
  console.info(
    `[depot/seed-from-scans] created=${result.created} scannedRows=${c.scannedRows} eligible=${c.eligible} alreadyInDepot=${c.alreadyInDepot} veroSkipped=${c.veroSkipped}`
  );
  return NextResponse.json({ created: result.created, ...publicPlan(result) });
});
