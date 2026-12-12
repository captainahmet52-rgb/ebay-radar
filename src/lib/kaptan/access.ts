// Kaptan Paneli erişimi: role = "operator" (arkadaş) ya da admin. Rol DB'den okunur —
// oturumdaki rol giriş anında donar, admin rolü sonradan değiştirince hemen geçerli olsun.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export type KaptanRole = "operator" | "admin";

function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return (process.env.ADMIN_EMAIL ?? "").split(",").map((e) => e.trim()).filter(Boolean).includes(email);
}

export async function kaptanRoleOf(userId: string): Promise<KaptanRole | null> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, email: true } });
  if (!u) return null;
  if (u.role === "admin" || isAdminEmail(u.email)) return "admin";
  if (u.role === "operator") return "operator";
  return null;
}

export interface KaptanContext {
  userId: string;
  role: KaptanRole;
  params: Promise<Record<string, string>>;
}

type Handler = (req: NextRequest, ctx: KaptanContext) => Promise<NextResponse>;

export function requireKaptan(handler: Handler) {
  return async (req: NextRequest, routeCtx: { params: Promise<Record<string, string>> }): Promise<NextResponse> => {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
    const role = await kaptanRoleOf(session.user.id);
    if (!role) return NextResponse.json({ error: "Bu sayfa yalnız Kaptan (operatör) içindir" }, { status: 403 });
    return handler(req, { userId: session.user.id, role, params: routeCtx.params });
  };
}

/** Kayıtlı kullanıcıyı Kaptan yapar (admin hesapları dönüştürülmez). */
export async function makeOperator(email: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() }, select: { id: true, role: true } });
  if (!user) throw new Error("Bu e-postayla kayıtlı kullanıcı yok — önce siteye üye olmalı");
  if (user.role === "admin") throw new Error("Admin hesabı Kaptan yapılamaz");
  if (user.role === "supplier") throw new Error("Bu hesap tedarikçi — önce tedarikçilikten çıkar");
  await prisma.user.update({ where: { id: user.id }, data: { role: "operator" } });
}

export async function removeOperator(userId: string): Promise<void> {
  await prisma.user.updateMany({ where: { id: userId, role: "operator" }, data: { role: "user" } });
}

export async function listOperators() {
  return prisma.user.findMany({
    where: { role: "operator" },
    select: { id: true, email: true, telegramChatId: true, createdAt: true },
    orderBy: { email: "asc" },
    take: 50,
  });
}
