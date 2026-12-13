// Partner API ortak yanıt yardımcıları.
import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import { PartnerError } from "@/lib/partner/errors";

export const NO_STORE = { "Cache-Control": "no-store" } as const;

export function zodMessage(error: ZodError): string {
  return error.issues[0]?.message ?? "Geçersiz istek";
}

/** PartnerError → Türkçe mesajla yanıt; diğer hatalar loglanıp genel mesaja çevrilir. */
export function failure(scope: string, err: unknown): NextResponse {
  if (err instanceof PartnerError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error(`[${scope}]`, err instanceof Error ? err.message : "hata");
  return NextResponse.json({ error: "Sunucu hatası, biraz sonra tekrar dene" }, { status: 500 });
}
