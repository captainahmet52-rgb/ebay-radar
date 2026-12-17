import { prisma } from "@/lib/prisma";
import { createJob, findJobByClientRef, getJob, isSharkApiConfigured } from "@/lib/sharkapi";
import { parseEtsyCopy, sniffImageMime } from "@/lib/etsy/photo-core";
import { saveEtsyImage } from "@/lib/etsy/media";
import { fallbackEtsyConcept } from "@/lib/etsy/fallback-copy";
import { etsyImageCount } from "@/lib/etsy/plans";
import { etsyQuota } from "@/lib/etsy/quota";
import { etsyProductPrompt } from "@/lib/etsy/product-prompts";
import { etsy3dProductionPrompts } from "@/lib/etsy/3d-image-prompts";
import { EtsyImagePromptsSchema } from "@/lib/schemas/etsy-image-prompts";
import { resolveEtsyImagePrompts } from "@/lib/etsy/image-prompts";

type Idea = { subject: string; details: string };
type Copy = { title: string; description: string; tags: string[] };

function required(name: string, fallback?: string): string {
  const value = process.env[name] || fallback;
  if (!value) throw new Error(`${name} eksik`);
  return value;
}

async function postJson<T>(url: string, headers: Record<string, string>, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`AI servisi HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

async function openaiJson<T>(prompt: string): Promise<T> {
  const response = await postJson<{ choices?: { message?: { content?: string } }[] }>(
    "https://api.openai.com/v1/chat/completions",
    { Authorization: `Bearer ${required("VITE_OPENAI_API_KEY", process.env.OPENAI_API_KEY)}` },
    { model: "gpt-4o-mini", response_format: { type: "json_object" }, messages: [{ role: "system", content: prompt }] },
  );
  const content = response.choices?.[0]?.message?.content;
  if (!content) throw new Error("AI metin yanıtı boş");
  return JSON.parse(content) as T;
}

async function sharkImage(prompt: string, referenceUrl: string | undefined, ref: string): Promise<string> {
  if (!isSharkApiConfigured()) throw new Error("SHARKAPI_KEY eksik");
  let job = await findJobByClientRef(ref).catch(() => null);
  if (!job) job = await createJob({ prompt, imageUrl: referenceUrl, clientRef: ref });
  for (let poll = 0; poll < 90; poll++) {
    if (job.status === "done" && job.image_url?.startsWith("https://")) return job.image_url;
    if (job.status === "failed" || job.status === "expired") throw new Error(`SharkAPI görsel işi ${job.status}: ${job.error ?? "bilinmeyen hata"}`);
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    job = await getJob(job.id);
  }
  throw new Error("SharkAPI görsel işi zaman aşımına uğradı");
}

async function permanentImage(url: string): Promise<string> {
  const source = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!source.ok) throw new Error(`Görsel indirilemedi HTTP ${source.status}`);
  const bytes = Buffer.from(await source.arrayBuffer());
  if (!sniffImageMime(bytes)) throw new Error("Geçersiz görsel türü");
  return saveEtsyImage(bytes);
}

export interface EtsyDraftInput {
  category: string;
  subCategory: string;
  runId: string;
  previousTitles?: string[];
  referenceImage?: string | null;
  imageCount?: 5 | 10;
  imagePrompts?: string[];
}

export async function generateEtsyDraft(input: EtsyDraftInput): Promise<{ title: string; description: string; tags: string[]; images: string[] }> {
  if (input.category === "Digital") throw new Error("Dijital ürün üretimi henüz desteklenmiyor");
  if (input.category === "3D" && !input.referenceImage) throw new Error("3D katalog ürünü için onaylı referans görsel gerekli");
  const imageCount = input.imageCount ?? 5;
  if (!EtsyImagePromptsSchema.safeParse({ prompts: input.imagePrompts }).success ||
    (input.imagePrompts?.length ?? 0) < imageCount) throw new Error(`${imageCount} görsel promptu gerekli`);
  const imagePrompts = input.imagePrompts as string[];
  const isBrooch = input.category === "Punch Needle" && input.subCategory === "Broş";
  const profile = etsyProductPrompt(input.category, input.subCategory);
  const shape = `${profile.subject}; ${profile.detail}`;
  let idea: Idea;
  let validated: Copy;
  try {
    idea = await openaiJson<Idea>(`Invent one original Etsy product concept for ${shape}. Avoid these previous products: ${input.previousTitles?.join("; ") || "none"}. Return JSON: {"subject":"short product name","details":"specific visual description with materials, shapes and colors"}.`);
    if (!idea.subject?.trim() || !idea.details?.trim()) throw new Error("Ürün fikri eksik");
    const copy = await openaiJson<Copy>(`Create Etsy SEO copy for ${shape}: ${idea.subject}. Details: ${idea.details}. Include relevant search terms naturally, such as ${profile.seo}. Return JSON with title (max 140 characters), description (plain text), and exactly 13 distinct lowercase tags (each max 20 characters). Do not claim materials or features absent from the description.`);
    validated = parseEtsyCopy(JSON.stringify(copy));
  } catch (error) {
    console.warn("[etsy/produce] AI metin servisi kullanılamıyor, katalog metni seçildi:", error instanceof Error ? error.message : String(error));
    const fallback = fallbackEtsyConcept(input.category, input.subCategory, input.runId, input.previousTitles);
    idea = { subject: fallback.subject, details: fallback.details };
    validated = parseEtsyCopy(JSON.stringify(fallback.copy));
  }
  const mainPrompt = input.category === "3D"
    ? `Edit the approved reference image into a realistic Etsy product photograph of ${profile.subject}. Preserve the exact product shape, part count, functional openings, proportions, colors and visible surface from the reference. ${profile.detail} Change only the backdrop, lighting and camera composition. Do not invent accessories, materials or features. No text, logo or watermark.`
    : `Professional realistic Etsy product photograph of ${shape}. Theme: ${idea.details}. Photo direction: ${imagePrompts[0]}. Preserve the item's identity and actual physical features. No text or watermark.`;
  const reference = input.referenceImage || (isBrooch
    ? "https://leanautomation.pro/etsy/references/punch-brooch.jpg"
    : undefined);
  if (input.category === "3D") {
    const prompts = etsy3dProductionPrompts(input.subCategory, imagePrompts, imageCount);
    const images: string[] = [];
    for (let index = 0; index < prompts.length; index += 2) {
      const batch = await Promise.all(prompts.slice(index, index + 2).map(async (prompt, offset) => {
        const image = await sharkImage(prompt, reference, `etsy:${input.runId}:3d:${index + offset}`);
        return permanentImage(image);
      }));
      images.push(...batch);
    }
    return { ...validated, images };
  }
  const first = await sharkImage(mainPrompt, reference, `etsy:${input.runId}:main`);
  const mainImage = await permanentImage(first);
  const selected = imagePrompts.slice(1, imageCount);
  const additional: string[] = [];
  for (let i = 0; i < selected.length; i += 2) {
    const pair = await Promise.all(selected.slice(i, i + 2).map(async (scene, offset) => {
      const index = i + offset;
      const image = await sharkImage(`Edit this image of ${profile.subject}. Keep the product and its physical features completely unchanged. Photo direction: ${scene}. Change only the camera view, lighting and surroundings. No text or watermark.`, mainImage, `etsy:${input.runId}:scene:${index}`);
      return permanentImage(image);
    }));
    additional.push(...pair);
  }
  const images = [mainImage, ...additional];
  return { ...validated, images };
}

/** One product per call; caller handles scheduling and payment gating. */
export async function produceEtsyProduct(storeId: string, runId: string): Promise<string> {
  const store = await prisma.etsyStore.findUnique({ where: { id: storeId } });
  if (!store || store.status !== "active" || store.paymentStatus !== "paid" ||
      (store.planExpiresAt && store.planExpiresAt <= new Date())) {
    throw new Error("Aktif, ödenmiş Etsy mağazası bulunamadı");
  }
  const pricing = await prisma.etsyCatalogPrice.findUnique({ where: { category_subCategory: { category: store.category, subCategory: store.subCategory } } });
  const price = store.currency === "TRY" ? pricing?.priceTry : pricing?.priceUsd;
  if (!pricing?.active || !price || price <= 0) throw new Error("Kategori satış fiyatı tanımlı değil");
  if (store.category === "3D" && !pricing.referenceImage) throw new Error("3D katalog ürünü için onaylı referans görsel gerekli");
  const quota = await etsyQuota(store);
  if (quota.remaining === 0) throw new Error("Etsy paketinin bu dönemdeki ürün hakkı doldu");
  const previous = await prisma.etsyProduct.findMany({
    where: { storeId }, orderBy: { createdAt: "desc" }, take: 40, select: { title: true },
  });
  const { title, description, tags, images } = await generateEtsyDraft({
    category: store.category, subCategory: store.subCategory, runId,
    previousTitles: previous.map((p) => p.title),
    referenceImage: store.category === "3D" ? pricing.referenceImage : store.referenceImage,
    imageCount: etsyImageCount(store.extraImages),
    imagePrompts: resolveEtsyImagePrompts(store.category, store.subCategory, store.imagePrompts, etsyImageCount(store.extraImages)),
  });
  if ((await etsyQuota(store)).remaining === 0) {
    throw new Error("Etsy paketinin ürün hakkı üretim sırasında doldu; görseller kontrol için saklandı");
  }
  const product = await prisma.etsyProduct.create({
    data: {
      userId: store.userId,
      storeId: store.id,
      title,
      description,
      tags,
      price,
      currency: store.currency,
      images,
      category: store.category,
      subCategory: store.subCategory,
      status: "pending",
      uploadStatus: "waiting",
    },
  });
  return product.id;
}
