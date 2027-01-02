import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";

/** Stable Etsy identifier for the signed-in Lean user, stored in the main database. */
export async function getOrCreateEtsyProfileId(email: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, etsyProfileId: true },
  });
  if (!user) throw new Error("Lean kullanıcısı bulunamadı");
  if (user.etsyProfileId) return user.etsyProfileId;

  return getOrCreateEtsyProfileIdByUserId(user.id);
}

export async function getOrCreateEtsyProfileIdByUserId(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, etsyProfileId: true },
  });
  if (!user) throw new Error("Lean kullanıcısı bulunamadı");
  if (user.etsyProfileId) return user.etsyProfileId;

  const profileId = randomUUID();
  const updated = await prisma.user.updateMany({
    where: { id: user.id, etsyProfileId: null },
    data: { etsyProfileId: profileId },
  });
  if (updated.count === 1) return profileId;

  const current = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { etsyProfileId: true },
  });
  if (!current.etsyProfileId) throw new Error("Etsy kimliği oluşturulamadı");
  return current.etsyProfileId;
}
