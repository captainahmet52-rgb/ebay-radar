// GET/POST /api/kaptan/servers — VDS kayıtları (Kaptan ve admin yönetir). Şifre / erişim bilgisi tutulmaz.
import { NextResponse } from "next/server";
import { requireKaptan } from "@/lib/kaptan/access";
import { createServer, KaptanServerError, listServers, ServerCreateSchema } from "@/lib/kaptan/servers";

export const GET = requireKaptan(async () => NextResponse.json(await listServers()));

export const POST = requireKaptan(async (req) => {
  const parsed = ServerCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
  try {
    const r = await createServer(parsed.data);
    return NextResponse.json({ ok: true, id: r.id });
  } catch (e) {
    if (e instanceof KaptanServerError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
});
