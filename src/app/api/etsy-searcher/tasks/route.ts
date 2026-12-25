// GET /api/etsy-searcher/tasks — sıradaki ürün ve tur sonrası bekleme.
import { NextResponse } from "next/server";
import { nextTasks, withRankAgent } from "@/lib/etsy/rank";
import { touchAgent } from "@/lib/scanner/agents";

export const GET = withRankAgent(async (req, agent) => NextResponse.json(await nextTasks(await touchAgent(agent, req.headers.get("x-extension-version")))));
