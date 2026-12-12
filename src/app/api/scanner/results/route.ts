// GET /api/scanner/results?kind=product&market=US&values=A,B — RADAR sonuç okur (x-radar-key).
import { NextRequest, NextResponse } from "next/server";
import { getResults, radarKeyOk } from "@/lib/scanner/requests";

export async function GET(req: NextRequest) {
  if (!radarKeyOk(req)) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const kind = sp.get("kind") === "keyword" ? "keyword" : "product";
  const market = sp.get("market") === "UK" ? "UK" : "US";
  const values = (sp.get("values") ?? "").split(",").filter(Boolean);
  if (!values.length) return NextResponse.json({ results: [] });
  return NextResponse.json({ results: await getResults(kind, market, values) });
}
