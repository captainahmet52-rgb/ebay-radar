import "dotenv/config";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { ETSY_3D_PRODUCTS } from "@/lib/etsy/3d-products";
import { saveEtsyImage } from "@/lib/etsy/media";
import { sniffImageMime } from "@/lib/etsy/photo-core";
import { ETSY_REFERENCE_MAX_BYTES } from "@/lib/schemas/etsy-reference";

type Source = { no: number; name: string; url: URL };
type Download = { source: Source; bytes: Buffer; hash: string };

const SOURCE_HOSTS = new Set(["cdn.listflow.pro", "vvtphwuqvhmlwnhjplnl.supabase.co"]);
const TOTAL_MAX_BYTES = 120 * 1024 * 1024;

function normalizeName(value: string): string {
  return value.toLocaleLowerCase("tr-TR").replace(/[\p{P}\p{S}\s]+/gu, "");
}

/** Kaynakta iki CDN URL'si virgül içerir; ilk iki virgül sütun sınırıdır. */
export function parseListflow3dCsv(text: string): Source[] {
  const lines = text.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  if (!lines[0]?.startsWith("No,")) throw new Error("CSV başlığı tanınmadı");
  const sources = lines.slice(1).map((line) => {
    const first = line.indexOf(",");
    const second = line.indexOf(",", first + 1);
    if (first < 1 || second < 0) throw new Error("CSV satırı bozuk");
    const no = Number(line.slice(0, first));
    const name = line.slice(first + 1, second).trim();
    const url = new URL(line.slice(second + 1).trim());
    if (url.protocol !== "https:" || !SOURCE_HOSTS.has(url.hostname)) {
      throw new Error(`${no}. satırdaki görsel kaynağı Listflow değil`);
    }
    return { no, name, url };
  });
  if (sources.length !== ETSY_3D_PRODUCTS.length) {
    throw new Error(`CSV ${sources.length}, katalog ${ETSY_3D_PRODUCTS.length} ürün içeriyor`);
  }
  sources.forEach((source, index) => {
    const expected = ETSY_3D_PRODUCTS[index];
    if (source.no !== index + 1 || normalizeName(source.name) !== normalizeName(expected)) {
      throw new Error(`${index + 1}. ürün eşleşmedi: CSV "${source.name}", katalog "${expected}"`);
    }
  });
  return sources;
}

async function download(source: Source): Promise<Download> {
  const response = await fetch(source.url, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
  if (!response.ok || !response.body) throw new Error(`${source.no}. görsel HTTP ${response.status}`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > ETSY_REFERENCE_MAX_BYTES) {
      await reader.cancel();
      throw new Error(`${source.no}. görsel 15 MB sınırını aştı`);
    }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks);
  if (!sniffImageMime(bytes)) throw new Error(`${source.no}. dosya JPEG/PNG/WebP değil`);
  return { source, bytes, hash: createHash("sha256").update(bytes).digest("hex") };
}

async function main() {
  const [csvPath, mode] = process.argv.slice(2);
  if (!csvPath || !["--check", "--apply"].includes(mode)) {
    throw new Error("Kullanım: npx tsx scripts/import-etsy-3d-references.ts <csv-yolu> --check|--apply");
  }
  const sources = parseListflow3dCsv(await readFile(csvPath, "utf8"));
  const downloads: Download[] = [];
  let totalBytes = 0;
  for (let index = 0; index < sources.length; index += 6) {
    const batch = await Promise.all(sources.slice(index, index + 6).map(download));
    totalBytes += batch.reduce((total, item) => total + item.bytes.length, 0);
    if (totalBytes > TOTAL_MAX_BYTES) throw new Error("Toplam görsel boyutu 120 MB sınırını aştı");
    downloads.push(...batch);
  }
  const hashToName = new Map<string, string>();
  for (const item of downloads) {
    const previous = hashToName.get(item.hash);
    if (previous) throw new Error(`Aynı görsel iki üründe kullanılıyor: ${previous} / ${item.source.name}`);
    hashToName.set(item.hash, item.source.name);
  }
  console.log(`Kontrol tamam: ${downloads.length} farklı görsel, ${(totalBytes / 1_048_576).toFixed(1)} MB.`);
  if (mode === "--check") return;
  if (!process.env.ETSY_MEDIA_DIR || !process.env.DATABASE_URL) {
    throw new Error("Uygulamak için ETSY_MEDIA_DIR ve DATABASE_URL gerekli");
  }
  const saved: { name: string; referenceImage: string }[] = [];
  for (let index = 0; index < downloads.length; index += 6) {
    saved.push(...await Promise.all(downloads.slice(index, index + 6).map(async (item) => ({
      name: ETSY_3D_PRODUCTS[item.source.no - 1],
      referenceImage: await saveEtsyImage(item.bytes),
    }))));
  }
  await prisma.$transaction(saved.map((item) => prisma.etsyCatalogPrice.upsert({
    where: { category_subCategory: { category: "3D", subCategory: item.name } },
    create: { category: "3D", subCategory: item.name, referenceImage: item.referenceImage },
    update: { referenceImage: item.referenceImage },
  })));
  console.log(`${saved.length} referans görseli VPS medya hacmine ve Etsy kataloğuna kaydedildi.`);
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("/import-etsy-3d-references.ts")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }).finally(() => prisma.$disconnect());
}
