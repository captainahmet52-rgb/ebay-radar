// POST /api/etsy-searcher/results — bir ürünün sıra / indirim / mağaza sonucu.
import { NextResponse } from "next/server";
import { ResultBody, saveRankResult, withRankAgent } from "@/lib/etsy/rank";
import { touchAgent } from "@/lib/scanner/agents";

export const POST = withRankAgent(async (req, agent) => {
  const parsed = ResultBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  return NextResponse.json(await saveRankResult(await touchAgent(agent, req.headers.get("x-extension-version")), parsed.data));
});
