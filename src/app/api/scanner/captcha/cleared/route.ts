// POST /api/scanner/captcha/cleared — Amazon doğrulama sayfası (CAPTCHA / "alışverişe devam et")
// bir insan tarafından RDP'den geçildi; eklenti sayfayı yalnız OKUYARAK bunu anladı ve haber veriyor.
// Dinlenmedeki / CAPTCHA durumundaki eklenti hemen aktif olur, yeni iş kiralayabilir.
import { NextRequest, NextResponse } from "next/server";
import { authenticateScanner, clearCaptcha } from "@/lib/scanner/agents";

export async function POST(req: NextRequest) {
  const agent = await authenticateScanner(req);
  if (!agent) return NextResponse.json({ error: "Eklenti anahtarı geçersiz" }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await clearCaptcha(agent)) });
}
