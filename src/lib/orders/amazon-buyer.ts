// Eklentinin kurulu olduğu Chrome = bir Amazon hesabı (AmazonBuyer).
import { z } from "zod";
import { prisma } from "@/lib/prisma";

export const MAX_AMAZON_BUYERS = 20;
export const BuyerName = z.string().trim().min(1).max(60);
export const Device = z.object({ key: z.string().uuid(), name: BuyerName });

/** Cihazın hesabını bulur/oluşturur; sınır doluysa yeni hesap açmaz (null). */
export async function upsertDeviceBuyer(userId: string, device: z.infer<typeof Device>): Promise<string | null> {
  const where = { userId_deviceKey: { userId, deviceKey: device.key } };
  const found = await prisma.amazonBuyer.findUnique({ where, select: { id: true, name: true } });
  if (found && found.name === device.name) return found.id;
  if (!found && (await prisma.amazonBuyer.count({ where: { userId } })) >= MAX_AMAZON_BUYERS) return null;
  const row = await prisma.amazonBuyer.upsert({
    where,
    create: { userId, deviceKey: device.key, name: device.name },
    update: { name: device.name },
    select: { id: true },
  });
  return row.id;
}
