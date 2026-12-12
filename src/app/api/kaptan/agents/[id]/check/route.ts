// POST /api/kaptan/agents/[id]/check — "Çalışıyor mu? Kontrol et": eklentinin şu anki durumu + Türkçe neden.
// Eklenti kendi nabzını 2 dakikada bir yollar; panel bu uçu 10 sn'de bir sorarak yeni nabzı yakalar.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireKaptan } from "@/lib/kaptan/access";
import { agentLiveness, livenessReason, livenessText } from "@/lib/kaptan/agent-status";

export const POST = requireKaptan(async (_req, { params }) => {
  const { id } = await params;
  const a = await prisma.scannerAgent.findUnique({ where: { id }, select: { status: true, lastSeenAt: true, restUntil: true, lastError: true } });
  if (!a) return NextResponse.json({ error: "Eklenti bulunamadı" }, { status: 404 });
  const now = new Date();
  const liveness = agentLiveness(a, now);
  return NextResponse.json({
    liveness,
    text: livenessText(liveness, a.lastSeenAt, now),
    reason: livenessReason(liveness, a.lastSeenAt, now),
    lastSeenAt: a.lastSeenAt,
    lastError: a.lastError,
  });
});
