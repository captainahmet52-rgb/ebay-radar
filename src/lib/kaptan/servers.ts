// Kaptan Paneli → Sunucular (VDS kayıtları). Şifre / erişim bilgisi ASLA saklanmaz.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { agentLiveness, isActiveLiveness, type AgentLiveness } from "@/lib/kaptan/agent-status";

export class KaptanServerError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export const SERVER_PASSWORD_HINT = "Şifre yazma — erişim bilgisi panele konmaz.";
const MAX_SERVERS = 200;

const text = (max: number) => z.string().trim().max(max);
/** IPv4 / IPv6 / alan adı karakterleri — komut ya da boşluk içeremez. */
const HOST = /^[A-Za-z0-9.:_-]+$/;

export const ServerCreateSchema = z.object({
  name: text(60).min(1, "Sunucuya bir ad ver"),
  ip: text(64).regex(HOST, "IP adresi geçersiz").nullish().or(z.literal("")),
  provider: text(60).nullish(),
  monthlyUsd: z.number().int("Aylık ücret tam dolar olsun").min(0).max(100_000).nullish(),
  note: text(500).nullish(),
});

export const ServerUpdateSchema = ServerCreateSchema.partial().extend({
  status: z.enum(["active", "closed"]).optional(),
});

export type ServerCreateInput = z.infer<typeof ServerCreateSchema>;
export type ServerUpdateInput = z.infer<typeof ServerUpdateSchema>;

const blankToNull = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

export interface ServerAgentChip {
  id: string;
  name: string;
  role: string;
  market: string;
  liveness: AgentLiveness;
}

export interface ServerView {
  id: string;
  name: string;
  ip: string | null;
  provider: string | null;
  monthlyUsd: number | null;
  note: string | null;
  status: string;
  openAgents: number;
  totalAgents: number;
  agents: ServerAgentChip[];
}

export async function listServers(now = new Date()): Promise<{ servers: ServerView[]; activeCount: number; monthlyTotalUsd: number }> {
  const [servers, agents] = await Promise.all([
    prisma.kaptanServer.findMany({ orderBy: [{ status: "asc" }, { createdAt: "asc" }], take: MAX_SERVERS }),
    prisma.scannerAgent.findMany({
      where: { serverId: { not: null } },
      select: { id: true, name: true, role: true, market: true, status: true, lastSeenAt: true, restUntil: true, serverId: true },
      take: 500,
    }),
  ]);
  const views = servers.map((s): ServerView => {
    const chips = agents
      .filter((a) => a.serverId === s.id)
      .map((a) => ({ id: a.id, name: a.name, role: a.role, market: a.market, liveness: agentLiveness(a, now) }));
    return {
      id: s.id,
      name: s.name,
      ip: s.ip,
      provider: s.provider,
      monthlyUsd: s.monthlyUsd,
      note: s.note,
      status: s.status,
      openAgents: chips.filter((c) => isActiveLiveness(c.liveness)).length,
      totalAgents: chips.length,
      agents: chips,
    };
  });
  const open = views.filter((v) => v.status === "active");
  return { servers: views, activeCount: open.length, monthlyTotalUsd: open.reduce((s, v) => s + (v.monthlyUsd ?? 0), 0) };
}

export async function createServer(input: ServerCreateInput) {
  const count = await prisma.kaptanServer.count();
  if (count >= MAX_SERVERS) throw new KaptanServerError("Çok fazla sunucu kayıtlı — kullanmadıklarını sil.");
  return prisma.kaptanServer.create({
    data: {
      name: input.name,
      ip: blankToNull(input.ip),
      provider: blankToNull(input.provider),
      monthlyUsd: input.monthlyUsd ?? null,
      note: blankToNull(input.note),
    },
    select: { id: true },
  });
}

export async function updateServer(id: string, input: ServerUpdateInput) {
  const data = {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.ip !== undefined ? { ip: blankToNull(input.ip) } : {}),
    ...(input.provider !== undefined ? { provider: blankToNull(input.provider) } : {}),
    ...(input.monthlyUsd !== undefined ? { monthlyUsd: input.monthlyUsd } : {}),
    ...(input.note !== undefined ? { note: blankToNull(input.note) } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
  };
  const r = await prisma.kaptanServer.updateMany({ where: { id }, data });
  if (r.count === 0) throw new KaptanServerError("Sunucu bulunamadı", 404);
  // Eklentilerde eski serbest "vds" metni sunucu adıyla senkron kalsın (CAPTCHA bildirimleri onu yazar)
  if (input.name !== undefined) await prisma.scannerAgent.updateMany({ where: { serverId: id }, data: { vds: input.name } });
}

export async function deleteServer(id: string) {
  const assigned = await prisma.scannerAgent.count({ where: { serverId: id } });
  if (assigned > 0) {
    throw new KaptanServerError(`Bu sunucuda ${assigned} eklenti var — önce eklentileri başka sunucuya taşı ya da sil. Sunucuyu kapatmak istiyorsan "Kapatıldı" de.`, 409);
  }
  const r = await prisma.kaptanServer.deleteMany({ where: { id } });
  if (r.count === 0) throw new KaptanServerError("Sunucu bulunamadı", 404);
}

/** Eklenti oluştururken / taşırken: sunucu var mı, kapalı değil mi? Adını döner. */
export async function requireOpenServer(id: string): Promise<{ id: string; name: string }> {
  const s = await prisma.kaptanServer.findUnique({ where: { id }, select: { id: true, name: true, status: true } });
  if (!s) throw new KaptanServerError("Sunucu bulunamadı", 404);
  if (s.status === "closed") throw new KaptanServerError("Bu sunucu kapatılmış — başka sunucu seç.");
  return { id: s.id, name: s.name };
}
