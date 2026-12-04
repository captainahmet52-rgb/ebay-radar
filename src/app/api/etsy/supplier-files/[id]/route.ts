import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/etsy/route-utils";
import { readFileFor } from "@/lib/etsy/supplier-orders";

/** GET /api/etsy/supplier-files/[id] — etiket/görsel indir (satıcı, atanmış tedarikçi ya da admin). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  const { id } = await params;
  const file = await readFileFor(id, session.user.id, isAdminEmail(session.user.email));
  if (!file) return NextResponse.json({ error: "Dosya bulunamadı" }, { status: 404 });
  return new NextResponse(new Uint8Array(file.data), {
    headers: {
      "Content-Type": file.mime,
      "Content-Disposition": `attachment; filename="${file.name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
