// Eklenti anahtarları — GET liste, POST yeni (düz metin YALNIZ bir kez döner), DELETE ?id= iptal.
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { MAX_ACTIVE_TOKENS, generateToken, hashToken } from "@/lib/extension-auth";

export const GET = requireAuth(async (_req, { userId }) => {
  const tokens = await prisma.extensionToken.findMany({
    where: { userId, revokedAt: null },
    select: { id: true, name: true, createdAt: true, lastUsedAt: true },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ data: tokens });
});

export const POST = requireAuth(async (_req, { userId }) => {
  const active = await prisma.extensionToken.count({ where: { userId, revokedAt: null } });
  if (active >= MAX_ACTIVE_TOKENS) {
    return NextResponse.json({ error: `En fazla ${MAX_ACTIVE_TOKENS} aktif anahtar — eskilerden birini iptal et` }, { status: 409 });
  }
  const token = generateToken();
  const row = await prisma.extensionToken.create({
    data: { userId, tokenHash: hashToken(token), name: "Chrome eklentisi" },
    select: { id: true, createdAt: true },
  });
  return NextResponse.json({ data: { ...row, token } }, { status: 201 });
});

export const DELETE = requireAuth(async (req, { userId }) => {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id gerekli" }, { status: 400 });
  const res = await prisma.extensionToken.updateMany({
    where: { id, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (res.count === 0) return NextResponse.json({ error: "Anahtar bulunamadı" }, { status: 404 });
  return NextResponse.json({ ok: true });
});
