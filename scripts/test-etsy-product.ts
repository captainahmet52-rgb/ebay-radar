import "dotenv/config";
import { randomUUID } from "node:crypto";
import { generateEtsyDraft } from "@/lib/etsy/produce-product";

async function main() {
  const requestedImages = process.argv.find((arg) => arg.startsWith("--images="))?.split("=")[1];
  const imageCount = requestedImages === "10" ? 10 : requestedImages === undefined || requestedImages === "5" ? 5 : null;
  if (!imageCount) throw new Error("Görsel sayısı --images=5 veya --images=10 olmalı");
  const runId = randomUUID();
  const draft = await generateEtsyDraft({ category: "Punch Needle", subCategory: "Broş", runId, imageCount });
  console.log(JSON.stringify({ runId, category: "Punch Needle", subCategory: "Broş", imageCount, ...draft }, null, 2));
}

main().catch((error) => {
  console.error("Etsy örnek ürün üretilemedi:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
