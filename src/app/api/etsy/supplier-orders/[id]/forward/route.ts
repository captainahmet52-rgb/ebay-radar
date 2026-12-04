import { NextResponse } from "next/server";
import { sellerContext, flowError } from "@/lib/etsy/route-utils";
import { forwardToSupplier, type UploadedFile } from "@/lib/etsy/supplier-orders";
import { DESIGN_MAX_FILES, NOTE_MAX } from "@/lib/etsy/supplier-core";

/** POST /api/etsy/supplier-orders/[id]/forward — multipart: note?, designs[] (≤4 görsel). Tedarikçi ücretini öder, gönderir. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await sellerContext();
  if (ctx instanceof NextResponse) return ctx;
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const note = String(form.get("note") ?? "").trim().slice(0, NOTE_MAX) || null;
  const entries = form.getAll("designs").filter((f): f is File => f instanceof File && f.size > 0);
  if (entries.length > DESIGN_MAX_FILES) {
    return NextResponse.json({ error: `En fazla ${DESIGN_MAX_FILES} görsel yüklenebilir` }, { status: 400 });
  }
  const designs: UploadedFile[] = await Promise.all(
    entries.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))
  );
  try {
    const { id } = await params;
    await forwardToSupplier({ userId: ctx.userId, id, note, designs });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return flowError(err, "etsy/supplier-orders forward");
  }
}
