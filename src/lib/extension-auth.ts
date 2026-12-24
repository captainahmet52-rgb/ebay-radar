// Chrome eklentisi kimlik doğrulaması — kullanıcı panelden bir anahtar üretir, eklentiye
// yapıştırır. DB'de yalnız SHA-256 özeti tutulur (anahtar bir kez gösterilir, sonra
// görülemez). Eklenti istekleri background service worker'dan gelir (host_permissions
// sayesinde CORS gerekmez). İptal edilen anahtar anında geçersizdir.

import { createHash, randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";

export const TOKEN_PREFIX = "lean_ext_";
export const MAX_ACTIVE_TOKENS = 5;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generateToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
}

/** "Bearer lean_ext_…" başlığını okur; geçersizse null (saf). */
export function readBearer(header: string | null): string | null {
  const m = header?.match(/^Bearer\s+(lean_ext_[A-Za-z0-9_-]{20,})$/);
  return m ? m[1] : null;
}

/** İstekteki eklenti anahtarının sahibini döner; geçersiz/iptal → null. */
export async function authenticateExtension(req: NextRequest): Promise<string | null> {
  const token = readBearer(req.headers.get("authorization"));
  if (!token) return null;
  const row = await prisma.extensionToken.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { id: true, userId: true, revokedAt: true },
  });
  if (!row || row.revokedAt) return null;
  await prisma.extensionToken
    .update({ where: { id: row.id }, data: { lastUsedAt: new Date() } })
    .catch(() => {});
  return row.userId;
}

/**
 * Sipariş botu kimliği: eklenti anahtarı ADMIN kullanıcıya aitse geçerli.
 * Bot tüm müşterilerin alıcı adreslerini gördüğü için normal kullanıcı anahtarı yetmez.
 */
export async function authenticateOrderBot(req: NextRequest): Promise<string | null> {
  const userId = await authenticateExtension(req);
  if (!userId) return null;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, email: true } });
  const isAdminEmail = Boolean(user?.email) && (process.env.ADMIN_EMAIL ?? "").split(",").map((email) => email.trim()).filter(Boolean).includes(user!.email!);
  return user?.role === "admin" || isAdminEmail ? userId : null;
}
