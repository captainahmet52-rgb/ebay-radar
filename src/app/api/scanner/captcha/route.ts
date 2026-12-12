// POST /api/scanner/captcha — eklenti Amazon CAPTCHA'sı gördü (DOKUNMADI). Dinlenmeye alınır,
// kiraladığı işler diğer eklentilere bırakılır; tekrar ederse Kaptan'a "elle çöz" uyarısı.
import { NextRequest, NextResponse } from "next/server";
import { authenticateScanner, reportCaptcha } from "@/lib/scanner/agents";

export async function POST(req: NextRequest) {
  const agent = await authenticateScanner(req);
  if (!agent) return NextResponse.json({ error: "Eklenti anahtarı geçersiz" }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await reportCaptcha(agent)) });
}
