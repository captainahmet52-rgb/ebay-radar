import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { createRegisteredUser } from "@/lib/register-user";
import { rateLimitAsync, getClientIp } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  // Brute-force / kötüye kullanım koruması — IP başına kalıcı (Redis) pencere.
  const ip = getClientIp(req);
  const limit = await rateLimitAsync(`register:${ip}`);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Çok fazla deneme. Lütfen daha sonra tekrar deneyin." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  try {
    const body = await req.json() as { email?: string; password?: string; referralCode?: string };
    const { email, password } = body;
    const referralCode = body.referralCode;

    if (!email || !password) {
      return NextResponse.json(
        { error: "E-posta ve şifre zorunludur" },
        { status: 400 }
      );
    }

    if (password.length < 8) {
      return NextResponse.json(
        { error: "Şifre en az 8 karakter olmalıdır" },
        { status: 400 }
      );
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return NextResponse.json(
        { error: "Geçersiz e-posta adresi" },
        { status: 400 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const user = await createRegisteredUser({ email, passwordHash, referralCode });

    return NextResponse.json(user, { status: 201 });
  } catch (err) {
    const error = err as { code?: string };
    // Prisma unique constraint ihlali
    if (error.code === "P2002") {
      return NextResponse.json(
        { error: "Bu e-posta adresi zaten kayıtlı" },
        { status: 409 }
      );
    }
    // LOG HİJYENİ: ham hata objesini basma (istek gövdesi/e-posta PII sızabilir) —
    // yalnız hata mesajını/kodunu logla.
    console.error("[register] hata:", err instanceof Error ? err.message : "bilinmeyen");
    return NextResponse.json(
      { error: "Sunucu hatası" },
      { status: 500 }
    );
  }
}
