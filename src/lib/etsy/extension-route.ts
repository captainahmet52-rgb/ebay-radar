import { NextResponse } from "next/server";
import { getClientIpFromHeaders, rateLimitAsync } from "@/lib/rate-limit";
import { bearerKey } from "@/lib/etsy/extension-key-core";
import { authorizeExtension, type StoreRef } from "@/lib/etsy/extension-sync";

const WINDOW_MS = 10 * 60 * 1000;
/** IP başına deneme sınırı — anahtar tahminini yavaşlatır (bir VDS'te birkaç mağaza olabilir). */
const IP_MAX = 120;

export const KEY_ERROR =
  "Eklenti anahtarı geçersiz. Lean Automation > Etsy > Mağazalarım sayfasından anahtarı alıp eklentiye gir.";

/**
 * Eklenti uçlarının ortak kapısı: IP sınırı, anahtar doğrulaması, mağaza başına sınır.
 * Başarılıysa mağaza, değilse hazır hata cevabı döner.
 */
export async function extensionGate(
  req: Request,
  clientId: string,
  bucket: string,
  perStoreMax: number
): Promise<StoreRef | NextResponse> {
  const ip = getClientIpFromHeaders(req.headers);
  const ipLimit = await rateLimitAsync(`etsy-ext-ip:${ip}`, IP_MAX, WINDOW_MS);
  if (!ipLimit.allowed) return NextResponse.json({ error: "Çok sık" }, { status: 429 });

  const store = await authorizeExtension(bearerKey(req.headers), clientId);
  if (!store) return NextResponse.json({ error: KEY_ERROR }, { status: 401 });

  const storeLimit = await rateLimitAsync(`${bucket}:${clientId}`, perStoreMax, WINDOW_MS);
  if (!storeLimit.allowed) return NextResponse.json({ error: "Çok sık" }, { status: 429 });
  return store;
}
