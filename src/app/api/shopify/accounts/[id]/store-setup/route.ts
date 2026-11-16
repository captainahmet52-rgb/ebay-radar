import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { decryptToken } from "@/lib/crypto";
import { rateLimitAsync } from "@/lib/rate-limit";
import { hasStoreAccess } from "@/lib/store-access";
import { buildStoreSetupContent, storeSetupInputSchema } from "@/lib/shopify/store-setup";
import { applyStoreSetup, findExistingContent } from "@/lib/shopify/store-setup-apply";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preview"), input: storeSetupInputSchema }),
  // overwrite: mağazadaki mevcut politika/sayfaların üzerine yazmayı satıcı onayladı
  z.object({ action: z.literal("apply"), overwrite: z.boolean().optional().default(false) }),
]);

// Depoda saklanan taslak (önizlenen içerik aynen uygulanır)
const draftSchema = z.object({
  input: storeSetupInputSchema,
  content: z.object({
    policies: z.array(z.object({ type: z.enum(["REFUND_POLICY", "SHIPPING_POLICY", "CONTACT_INFORMATION"]), title: z.string(), body: z.string() })),
    pages: z.array(z.object({ handle: z.string(), title: z.string(), body: z.string() })),
  }),
});

/** GET /api/shopify/accounts/[id]/store-setup — kayıtlı taslak (formu doldurmak için) + son uygulama. */
export const GET = requireAuth(async (_req, { userId, params }) => {
  const { id } = await params;
  const account = await prisma.shopifyAccount.findFirst({
    where: { id, userId },
    select: { storeSetupDraft: true, storeSetupAppliedAt: true },
  });
  if (!account) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });
  const draft = draftSchema.safeParse(account.storeSetupDraft);
  return NextResponse.json({
    draft: draft.success ? draft.data : null,
    appliedAt: account.storeSetupAppliedAt,
  });
});

/**
 * POST /api/shopify/accounts/[id]/store-setup
 *   { action: "preview", input } → politika/sayfa metinlerini üretir, taslağa yazar, döner
 *   { action: "apply" }          → taslağı mağazaya uygular (politikalar + sayfalar)
 */
export const POST = requireAuth(async (req, { userId, params }) => {
  const { id } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json({ error: issue?.message ? `Geçersiz bilgi: ${issue.message}` : "Geçersiz istek" }, { status: 400 });
  }

  const account = await prisma.shopifyAccount.findFirst({ where: { id, userId } });
  if (!account) return NextResponse.json({ error: "Mağaza bulunamadı veya erişim yetkiniz yok" }, { status: 404 });

  // AI (Hakkımızda) ve Shopify çağrıları var — kötüye kullanım freni
  const rl = await rateLimitAsync(`store-setup:${userId}`, 10, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Çok fazla deneme — biraz sonra tekrar dene." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  const connected = account.isActive && hasStoreAccess(account) && account.accessTokenEncrypted && !account.uninstalledAt;

  if (parsed.data.action === "preview") {
    if (!connected) {
      return NextResponse.json({ error: "Mağaza bağlı/aktif değil — önce bağlantıyı ve paketi kontrol et" }, { status: 409 });
    }
    const content = await buildStoreSetupContent(parsed.data.input);
    await prisma.shopifyAccount.update({
      where: { id },
      // JSON kolonuna düz nesne olarak yazılır (StoreSetupContent yalnız string/dizi taşır)
      data: { storeSetupDraft: JSON.parse(JSON.stringify({ input: parsed.data.input, content })) as Prisma.InputJsonObject },
    });
    return NextResponse.json({ ok: true, content });
  }

  if (!account.isActive || !hasStoreAccess(account)) {
    return NextResponse.json({ error: "Mağaza aboneliği aktif değil", needUpgrade: true }, { status: 402 });
  }
  if (!account.accessTokenEncrypted || account.uninstalledAt) {
    return NextResponse.json({ error: "Mağaza bağlantısı yok — yeniden bağla" }, { status: 409 });
  }
  const draft = draftSchema.safeParse(account.storeSetupDraft);
  if (!draft.success) {
    return NextResponse.json({ error: "Önce metinleri önizle" }, { status: 409 });
  }

  const token = decryptToken(account.accessTokenEncrypted);
  if (!parsed.data.overwrite) {
    // Kontrol edilemezse (ör. eksik izin) sessizce üzerine yazılmaz — satıcıya sorulur
    const existing = await findExistingContent(account.shopDomain, token, draft.data.content).catch(() => [
      "Mevcut politika/sayfalar kontrol edilemedi — varsa üzerine yazılabilir",
    ]);
    if (existing.length > 0) {
      return NextResponse.json({ needsConfirm: true, existing }, { status: 409 });
    }
  }

  const results = await applyStoreSetup(account.shopDomain, token, draft.data.content);
  const allOk = results.every((r) => r.ok);
  // "Uygulandı" yalnız tamamı yazıldıysa — kısmi başarı hazır gibi görünmesin
  if (allOk) {
    await prisma.shopifyAccount.update({ where: { id }, data: { storeSetupAppliedAt: new Date() } });
  }
  return NextResponse.json({ ok: allOk, results }, { status: allOk ? 200 : 207 });
});
