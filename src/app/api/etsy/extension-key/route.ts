import { NextResponse } from "next/server";
import { rateLimitAsync } from "@/lib/rate-limit";
import { requireAuth } from "@/lib/api-helpers";
import { getOrCreateEtsyProfileIdByUserId } from "@/lib/etsy/identity";
import { flowError } from "@/lib/etsy/route-utils";
import { extensionKeyInfo, extensionUpdateFor, issueExtensionKey } from "@/lib/etsy/extension-sync";

/** GET /api/etsy/extension-key — anahtar var mı, son 4 karakteri, son kullanım; eklenti eskiyse yeni sürüm. Anahtarın kendisi dönmez. */
export const GET = requireAuth(async (_req, { userId }) => {
  const profileId = await getOrCreateEtsyProfileIdByUserId(userId);
  try {
    const [info, update] = await Promise.all([extensionKeyInfo(profileId), extensionUpdateFor(profileId)]);
    return NextResponse.json({ key: info, update }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return flowError(err, "etsy/extension-key GET");
  }
});

/** POST /api/etsy/extension-key — yeni anahtar üretir (eskisi geçersiz olur), BİR KEZ gösterilir. */
export const POST = requireAuth(async (_req, { userId }) => {
  const profileId = await getOrCreateEtsyProfileIdByUserId(userId);
  const limit = await rateLimitAsync(`etsy-ext-key:${userId}`, 10, 60 * 60 * 1000);
  if (!limit.allowed) return NextResponse.json({ error: "Çok sık, biraz sonra dene" }, { status: 429 });
  try {
    const key = await issueExtensionKey(profileId);
    return NextResponse.json({ key }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return flowError(err, "etsy/extension-key POST");
  }
});
