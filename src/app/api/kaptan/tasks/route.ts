// GET  /api/kaptan/tasks → { open, closed }  (açık görevler + son 14 günde kapananlar)
// POST /api/kaptan/tasks → admin elle görev verir { title, howTo?, priority? }
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireKaptan } from "@/lib/kaptan/access";
import { createManualTask, listTasks } from "@/lib/kaptan/tasks";

export const GET = requireKaptan(async () => {
  return NextResponse.json(await listTasks());
});

const Body = z.object({
  title: z.string().trim().min(3, "Başlık en az 3 karakter olmalı").max(200),
  howTo: z.string().trim().max(2000).optional().default(""),
  priority: z.enum(["normal", "urgent"]).optional().default("normal"),
});

export const POST = requireKaptan(async (req, { role }) => {
  if (role !== "admin") return NextResponse.json({ error: "Görevi yalnız admin verir" }, { status: 403 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
  const id = await createManualTask(parsed.data);
  return NextResponse.json({ ok: true, id });
});
