import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getOrCreateEtsyProfileId, isEtsyflowConfigured } from "@/lib/etsyflow";
import { SupplierFlowError } from "@/lib/etsy/supplier-orders";

/** İş kuralı hatasını kullanıcıya, beklenmeyeni loga. */
export function flowError(err: unknown, where: string): NextResponse {
  if (err instanceof SupplierFlowError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error(`[${where}]`, err);
  return NextResponse.json({ error: "Bir şeyler ters gitti, tekrar dene" }, { status: 500 });
}

export type SellerContext = { userId: string; profileId: string };

/** Giriş yapmış satıcı + EtsyFlow profil kimliği; olmazsa hazır hata cevabı. */
export async function sellerContext(): Promise<SellerContext | NextResponse> {
  const session = await auth();
  if (!session?.user?.id || !session.user.email) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  if (!isEtsyflowConfigured()) return NextResponse.json({ error: "Etsy bağlantısı yapılandırılmadı" }, { status: 503 });
  const profileId = await getOrCreateEtsyProfileId(session.user.email);
  return { userId: session.user.id, profileId };
}

export function isAdminEmail(email: string | null | undefined): boolean {
  const admins = (process.env.ADMIN_EMAIL ?? "").split(",").map((e) => e.trim()).filter(Boolean);
  return Boolean(email && admins.includes(email));
}
