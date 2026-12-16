import "dotenv/config";
import { randomUUID } from "node:crypto";
import { generateEtsyDraft } from "@/lib/etsy/produce-product";

async function main() {
  const runId = randomUUID();
  const draft = await generateEtsyDraft({ category: "Punch Needle", subCategory: "Broş", runId });
  console.log(JSON.stringify({ runId, category: "Punch Needle", subCategory: "Broş", ...draft }, null, 2));
}

main().catch((error) => {
  console.error("Etsy örnek ürün üretilemedi:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
