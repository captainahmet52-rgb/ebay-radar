// POST /api/kaptan/tasks/[id]
//   { action: "recheck", note? } → "Yaptım": sorunu yeniden ölçer; düzelmişse kapanır, değilse "Hâlâ: …" döner
//   { action: "cancel" }          → admin görevi iptal eder
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireKaptan } from "@/lib/kaptan/access";
import { cancelTask, recheckTask, TaskError } from "@/lib/kaptan/tasks";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("recheck"), note: z.string().max(500).nullish() }),
  z.object({ action: z.literal("cancel") }),
]);

export const POST = requireKaptan(async (req, { userId, role, params }) => {
  const { id } = await params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  try {
    if (parsed.data.action === "cancel") {
      if (role !== "admin") return NextResponse.json({ error: "Görevi yalnız admin iptal eder" }, { status: 403 });
      await cancelTask(id, userId);
      return NextResponse.json({ ok: true });
    }
    const r = await recheckTask(id, userId, parsed.data.note);
    return NextResponse.json(r);
  } catch (e) {
    if (e instanceof TaskError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[kaptan/tasks] işlem hatası:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "İşlem yapılamadı" }, { status: 500 });
  }
});
