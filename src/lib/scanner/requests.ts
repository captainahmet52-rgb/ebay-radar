// Ürün verisi (ASIN sayfası) + ASIN toplayıcı (anahtar kelime araması) kuyruğu.
// Radar istekleri buraya yazar (x-radar-key), eklentiler kiralayıp işler, Radar sonucu okur.

import { createHash, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { chunk } from "@/lib/batch";
import { recordWork, type ScannerAgentRow } from "@/lib/scanner/agents";

export type RequestKind = "product" | "keyword";
export const ROLE_KIND: Record<string, RequestKind | undefined> = { product: "product", asin: "keyword" };
const LEASE_MS = 15 * 60_000;
/** Aynı istek bu kadar süre içinde tekrar gelirse yeniden taranmaz (sonuç taze). */
const FRESH_MS = 24 * 3600_000;
const MAX_ATTEMPTS = 3;
/** Radar tek istekte en fazla bu kadar değer sorabilir. */
const MAX_RESULT_VALUES = 200;

export function radarKeyOk(req: NextRequest): boolean {
  const expected = process.env.RADAR_SCAN_KEY;
  const got = req.headers.get("x-radar-key");
  if (!expected || !got) return false;
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(got).digest();
  return timingSafeEqual(a, b);
}

export function cleanValue(kind: RequestKind, v: string): string | null {
  const t = v.trim();
  if (kind === "product") return /^[A-Z0-9]{10}$/i.test(t) ? t.toUpperCase() : null;
  const k = t.replace(/\s+/g, " ").toLowerCase();
  return k.length >= 2 && k.length <= 80 ? k : null;
}

export async function enqueueRequests(kind: RequestKind, market: string, values: string[], source = "radar") {
  const clean = [...new Set(values.map((v) => cleanValue(kind, v)).filter((v): v is string => Boolean(v)))];
  let queued = 0;
  for (const part of chunk(clean, 200)) {
    const created = await prisma.scanRequest.createMany({
      data: part.map((value) => ({ kind, market, value, source })),
      skipDuplicates: true,
    });
    queued += created.count;
    // Eski / başarısız olanları tekrar sıraya al
    const reset = await prisma.scanRequest.updateMany({
      where: {
        kind,
        market,
        value: { in: part },
        OR: [{ status: "failed" }, { status: "done", doneAt: { lt: new Date(Date.now() - FRESH_MS) } }],
      },
      data: { status: "pending", attempts: 0, error: null, leasedBy: null, leasedUntil: null },
    });
    queued += reset.count;
  }
  return { queued, total: clean.length };
}

export async function leaseRequests(agent: ScannerAgentRow, limit: number) {
  const kind = ROLE_KIND[agent.role];
  if (!kind) return [];
  const now = new Date();
  const where: Prisma.ScanRequestWhereInput = {
    kind,
    market: agent.market,
    OR: [{ status: "pending" }, { status: "leased", leasedUntil: { lt: now } }],
  };
  const candidates = await prisma.scanRequest.findMany({ where, orderBy: { createdAt: "asc" }, take: Math.min(Math.max(limit, 1), 20), select: { id: true } });
  if (!candidates.length) return [];
  await prisma.scanRequest.updateMany({
    where: { id: { in: candidates.map((c) => c.id) }, OR: where.OR },
    data: { status: "leased", leasedBy: agent.id, leasedUntil: new Date(now.getTime() + LEASE_MS), attempts: { increment: 1 } },
  });
  const mine = await prisma.scanRequest.findMany({
    where: { id: { in: candidates.map((c) => c.id) }, leasedBy: agent.id, status: "leased" },
    select: { id: true, kind: true, market: true, value: true },
  });
  return mine;
}

export interface RequestResultInput {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string | null;
}

export async function submitRequestResults(agent: ScannerAgentRow, results: RequestResultInput[]) {
  let done = 0;
  for (const r of results) {
    const row = await prisma.scanRequest.findFirst({ where: { id: r.id, leasedBy: agent.id, status: "leased" }, select: { attempts: true } });
    if (!row) continue;
    if (r.ok) {
      await prisma.scanRequest.update({
        where: { id: r.id },
        data: { status: "done", result: (r.result ?? null) as Prisma.InputJsonValue, error: null, doneAt: new Date(), leasedBy: null, leasedUntil: null },
      });
      done++;
    } else {
      await prisma.scanRequest.update({
        where: { id: r.id },
        data: {
          status: row.attempts >= MAX_ATTEMPTS ? "failed" : "pending",
          error: (r.error ?? "okunamadı").slice(0, 200),
          leasedBy: null,
          leasedUntil: null,
        },
      });
    }
  }
  await recordWork(agent.id, results.length, agent);
  return { done };
}

export async function getResults(kind: RequestKind, market: string, values: string[]) {
  const clean = [...new Set(values.slice(0, MAX_RESULT_VALUES).map((v) => cleanValue(kind, v)).filter((v): v is string => Boolean(v)))];
  const rows = await prisma.scanRequest.findMany({
    where: { kind, market, value: { in: clean } },
    select: { value: true, status: true, result: true, doneAt: true },
  });
  return rows;
}

export async function queueStats() {
  const rows = await prisma.scanRequest.groupBy({ by: ["kind", "market", "status"], _count: { _all: true } });
  return rows.map((r) => ({ kind: r.kind, market: r.market, status: r.status, count: r._count._all }));
}
