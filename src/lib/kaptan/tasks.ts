// Kaptan Paneli → Görevler: otomatik iş listesi (DB + bildirim). Ölçüm kuralları tasks-measure.ts'de (saf).
// Para / satıcı bilgisi içermez; Telegram metinleri yalnız eklenti/sunucu/sipariş adedi söyler.
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { chunk } from "@/lib/batch";
import { notifyOperators, notifyOwner } from "@/lib/ops/notify";
import { agentLiveness } from "./agent-status";
import { getAgentCapacity } from "./capacity";
import { attentionOrderAges } from "./orders";
import {
  AUTO_KINDS,
  decideSync,
  measureProblems,
  stillProblem,
  type Problem,
  type Snapshot,
  type TaskPriority,
} from "./tasks-measure";

const MAX_AGENTS = 1000;
const MAX_SERVERS = 200;
const MAX_OPEN_TASKS = 500;
const CLOSED_DAYS = 14;
const CLOSED_LIMIT = 100;
const TITLE_MAX = 200;
const HOWTO_MAX = 2000;
const NOTE_MAX = 500;

export class TaskError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
  }
}

export interface TaskView {
  id: string;
  kind: string;
  title: string;
  howTo: string;
  priority: TaskPriority;
  status: string;
  note: string | null;
  lastCheck: string | null;
  openedAt: string;
  closedAt: string | null;
  /** Açıldığından beri geçen tam gün (gecikme rozeti) */
  daysOpen: number;
}

type TaskRow = {
  id: string;
  kind: string;
  title: string;
  howTo: string;
  priority: string;
  status: string;
  note: string | null;
  lastCheck: string | null;
  openedAt: Date;
  closedAt: Date | null;
};

const TASK_SELECT = {
  id: true,
  kind: true,
  title: true,
  howTo: true,
  priority: true,
  status: true,
  note: true,
  lastCheck: true,
  openedAt: true,
  closedAt: true,
} as const;

function toView(t: TaskRow, now: Date): TaskView {
  return {
    id: t.id,
    kind: t.kind,
    title: t.title,
    howTo: t.howTo,
    priority: t.priority === "urgent" ? "urgent" : "normal",
    status: t.status,
    note: t.note,
    lastCheck: t.lastCheck,
    openedAt: t.openedAt.toISOString(),
    closedAt: t.closedAt ? t.closedAt.toISOString() : null,
    daysOpen: Math.max(0, Math.floor((now.getTime() - t.openedAt.getTime()) / 86_400_000)),
  };
}

/** Anlık görüntü: eklentiler + sunucular + kapasite + bekleyen elle siparişler (hepsi sınırlı). */
export async function buildSnapshot(now: Date): Promise<Snapshot> {
  const [agents, servers, capacities, manualOrders] = await Promise.all([
    prisma.scannerAgent.findMany({
      take: MAX_AGENTS,
      select: { id: true, name: true, role: true, market: true, status: true, serverId: true, lastSeenAt: true, restUntil: true, createdAt: true, totalCount: true },
    }),
    prisma.kaptanServer.findMany({ take: MAX_SERVERS, select: { id: true, name: true, status: true } }),
    getAgentCapacity(),
    attentionOrderAges(),
  ]);
  return {
    now,
    agents: agents.map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      market: a.market,
      status: a.status,
      serverId: a.serverId,
      lastSeenAt: a.lastSeenAt,
      createdAt: a.createdAt,
      totalCount: a.totalCount,
      liveness: agentLiveness({ status: a.status, lastSeenAt: a.lastSeenAt, restUntil: a.restUntil }, now),
    })),
    servers,
    capacities: capacities.map((c) => ({ role: c.role, market: c.market, active: c.active, total: c.total, target: c.target, enough: c.enough })),
    manualOrders,
  };
}

export interface WatchResult {
  opened: number;
  resolved: number;
  updated: number;
  notified: number;
}

/**
 * 10 dakikada bir: sorunları ölç → yeni görev aç, düzelenleri "kendiliğinden düzeldi" kapat,
 * değişenleri güncelle. YENİ acil görev için Kaptan'a hemen Telegram gider.
 */
export async function runTaskWatch(now: Date = new Date()): Promise<WatchResult> {
  const snap = await buildSnapshot(now);
  const problems = measureProblems(snap);
  const open = await prisma.kaptanTask.findMany({
    where: { status: "open", kind: { in: [...AUTO_KINDS] } },
    orderBy: { openedAt: "asc" },
    take: MAX_OPEN_TASKS,
    select: { id: true, dedupeKey: true, kind: true, title: true, howTo: true, priority: true },
  });
  const plan = decideSync(open, problems);

  for (const part of chunk(plan.toOpen, 100)) {
    await prisma.kaptanTask.createMany({
      data: part.map((p) => ({ dedupeKey: p.dedupeKey, kind: p.kind, title: p.title, howTo: p.howTo, priority: p.priority, openedAt: now })),
    });
  }
  for (const part of chunk(plan.toResolve, 500)) {
    await prisma.kaptanTask.updateMany({
      where: { id: { in: part }, status: "open" },
      data: { status: "auto_resolved", closedAt: now, lastCheck: "kendiliğinden düzeldi" },
    });
  }
  for (const u of plan.toUpdate) {
    await prisma.kaptanTask.updateMany({ where: { id: u.id, status: "open" }, data: { title: u.title, howTo: u.howTo, priority: u.priority } });
  }

  let notified = 0;
  for (const p of plan.toOpen.filter((x) => x.priority === "urgent")) {
    const opts = { dedupeKey: `task.${p.dedupeKey}`, dedupeMs: 12 * 3600_000 };
    await notifyOperators(`🚨 Acil iş: ${p.title}\nPanelde Görevler sekmesinde adım adım anlatım var.`, opts);
    await notifyOwner("urgent", `Kaptan'a acil iş açıldı: ${p.title}`, opts);
    notified += 1;
  }
  return { opened: plan.toOpen.length, resolved: plan.toResolve.length, updated: plan.toUpdate.length, notified };
}

export async function listTasks(now: Date = new Date()): Promise<{ open: TaskView[]; closed: TaskView[] }> {
  const since = new Date(now.getTime() - CLOSED_DAYS * 86_400_000);
  const [open, closed] = await Promise.all([
    prisma.kaptanTask.findMany({ where: { status: "open" }, take: MAX_OPEN_TASKS, select: TASK_SELECT }),
    prisma.kaptanTask.findMany({ where: { status: { not: "open" }, closedAt: { gte: since } }, orderBy: { closedAt: "desc" }, take: CLOSED_LIMIT, select: TASK_SELECT }),
  ]);
  const views = open.map((t) => toView(t, now));
  // Acil önce, sonra en eski
  views.sort((a, b) => Number(b.priority === "urgent") - Number(a.priority === "urgent") || a.openedAt.localeCompare(b.openedAt));
  return { open: views, closed: closed.map((t) => toView(t, now)) };
}

/** Status / Bugün için: açık ve acil görev sayısı. */
export async function taskCounts(): Promise<{ open: number; urgent: number }> {
  const [open, urgent] = await Promise.all([
    prisma.kaptanTask.count({ where: { status: "open" } }),
    prisma.kaptanTask.count({ where: { status: "open", priority: "urgent" } }),
  ]);
  return { open, urgent };
}

export interface RecheckResult {
  ok: boolean;
  message: string;
}

/**
 * "Yaptım": sorunu yeniden ölç. Düzelmişse görev kapanır (done), sürüyorsa "Hâlâ: …" mesajı döner
 * ve lastCheck'e yazılır. Elle (manual) görev doğrudan kapanır.
 */
export async function recheckTask(id: string, userId: string, note?: string | null, now: Date = new Date()): Promise<RecheckResult> {
  const task = await prisma.kaptanTask.findUnique({ where: { id }, select: { id: true, status: true, kind: true, dedupeKey: true } });
  if (!task) throw new TaskError("Görev bulunamadı", 404);
  if (task.status !== "open") throw new TaskError("Bu görev zaten kapanmış", 409);
  const cleanNote = note?.trim().slice(0, NOTE_MAX) || null;

  if (task.kind === "manual") {
    await prisma.kaptanTask.updateMany({
      where: { id, status: "open" },
      data: { status: "done", closedAt: now, closedById: userId, lastCheck: null, ...(cleanNote ? { note: cleanNote } : {}) },
    });
    return { ok: true, message: "Tamam, görev kapandı" };
  }

  const problem: Problem | null = stillProblem(task.dedupeKey, measureProblems(await buildSnapshot(now)));
  if (!problem) {
    await prisma.kaptanTask.updateMany({
      where: { id, status: "open" },
      data: { status: "done", closedAt: now, closedById: userId, lastCheck: "Düzelmiş", ...(cleanNote ? { note: cleanNote } : {}) },
    });
    return { ok: true, message: "Süper — sorun düzelmiş, görev kapandı" };
  }
  const message = `Hâlâ: ${problem.title}`.slice(0, TITLE_MAX + 10);
  await prisma.kaptanTask.updateMany({ where: { id, status: "open" }, data: { lastCheck: message, ...(cleanNote ? { note: cleanNote } : {}) } });
  return { ok: false, message };
}

export interface ManualTaskInput {
  title: string;
  howTo: string;
  priority: TaskPriority;
}

/** Admin'in elle verdiği görev ("Yaptım" ile doğrudan kapanır). */
export async function createManualTask(input: ManualTaskInput): Promise<string> {
  const row = await prisma.kaptanTask.create({
    data: {
      dedupeKey: `manual:${randomUUID()}`,
      kind: "manual",
      title: input.title.trim().slice(0, TITLE_MAX),
      howTo: input.howTo.trim().slice(0, HOWTO_MAX) || "Görevi yap, sonra \"Yaptım\"a bas.",
      priority: input.priority,
    },
    select: { id: true },
  });
  return row.id;
}

export async function cancelTask(id: string, userId: string, now: Date = new Date()): Promise<void> {
  const r = await prisma.kaptanTask.updateMany({
    where: { id, status: "open" },
    data: { status: "cancelled", closedAt: now, closedById: userId },
  });
  if (r.count === 0) throw new TaskError("Görev bulunamadı ya da zaten kapanmış", 404);
}
