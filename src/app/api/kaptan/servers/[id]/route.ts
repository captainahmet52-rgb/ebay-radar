// PATCH/DELETE /api/kaptan/servers/[id] — düzenle / not yaz / "Kapatıldı" yap / sil (eklenti varsa silinmez).
import { NextResponse } from "next/server";
import { requireKaptan } from "@/lib/kaptan/access";
import { deleteServer, KaptanServerError, ServerUpdateSchema, updateServer } from "@/lib/kaptan/servers";

export const PATCH = requireKaptan(async (req, { params }) => {
  const { id } = await params;
  const parsed = ServerUpdateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
  try {
    await updateServer(id, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof KaptanServerError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
});

export const DELETE = requireKaptan(async (_req, { params }) => {
  const { id } = await params;
  try {
    await deleteServer(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof KaptanServerError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
});
