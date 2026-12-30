import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { createJob, findJobByClientRef, getJob, isSharkApiConfigured } from "@/lib/sharkapi";
import { ETSY_TEXT_MODEL, keywordHint, parseEtsyCopy, sniffImageMime } from "@/lib/etsy/photo-core";
import { saveEtsyImage } from "@/lib/etsy/media";
import { goodKeywords } from "@/lib/etsy/erank";
import { fallbackEtsyConcept } from "@/lib/etsy/fallback-copy";
import { etsyImageCount } from "@/lib/etsy/plans";
import { etsyQuota } from "@/lib/etsy/quota";
import { etsyProductPrompt } from "@/lib/etsy/product-prompts";
import { EtsyImagePromptsSchema } from "@/lib/schemas/etsy-image-prompts";
import { resolveEtsyImagePrompts } from "@/lib/etsy/image-prompts";
import { ETSY_CUSTOM_CATEGORY, ETSY_MIXED_SUBCATEGORY } from "@/lib/etsy-catalog";
import { ETSY_3D_PRINT_RULES, ETSY_PLA_SURFACE_RULES, ETSY_REAL_PHOTO_RULES, ETSY_SIMPLE_MANUFACTURING_GUIDANCE } from "@/lib/etsy/manufacturing-guidance";
import { PROMPT_MAX } from "@/lib/sharkapi";
import { fetchRadarConcept, isRadarConceptConfigured } from "@/lib/etsy/radar-concept";
import { productTypeWeights, topSellerHint, topSellerTitles } from "@/lib/etsy/radar-trends";
import { eligibleTypesWhere, etsySalePrice } from "@/lib/etsy/eligible-types";

export type EtsyIdea = { subject: string; details: string };
type Copy = { title: string; description: string; tags: string[] };
type GeneratedConcept = { idea: EtsyIdea; copy: Copy };
type ReservedIdea = GeneratedConcept & { id: string };

export const COMPLEX_DESIGN_TERMS = /intricate|ornate|filigree|delicate|tiny|micro|fine detail|thin (spike|limb|wall|edge)|fragile|deep undercut|complex pattern|many (small|separate)|layered relief|dense texture|highly detailed/i;

function assertSupplierFriendlyIdea(idea: EtsyIdea): EtsyIdea {
  const subject = idea.subject.trim();
  const details = idea.details.trim();
  if (!subject || !details) throw new Error("Ürün fikri eksik");
  if (COMPLEX_DESIGN_TERMS.test(`${subject} ${details}`)) {
    throw new Error("AI fikri tedarikçi dostu sadelik kuralını ihlal etti");
  }
  return { subject, details };
}

async function resolveProductionType(store: { category: string; subCategory: string; currency: string; productTypes: string[] }, runId: string): Promise<string> {
  if (store.subCategory !== ETSY_MIXED_SUBCATEGORY) return store.subCategory;
  const eligible = await prisma.etsyCatalogPrice.findMany({
    where: eligibleTypesWhere(store),
    select: { subCategory: true },
    orderBy: { subCategory: "asc" },
  });
  if (!eligible.length) throw new Error("Bu kategoride fiyatı ve referans görseli hazır aktif ürün yok");
  // Çok satanı bol olan tür havuzda birden fazla kez yer alır; radar verisi yoksa hepsi eşit.
  const weights = await productTypeWeights(store.category);
  const pool = eligible.flatMap((type) => Array.from({ length: weights.get(type.subCategory) ?? 1 }, () => type));
  // Stable per run, so retries do not silently switch product type.
  const index = Number.parseInt(createHash("sha256").update(`${store.category}:${store.subCategory}:${runId}`).digest("hex").slice(0, 8), 16) % pool.length;
  return pool[index].subCategory;
}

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
    { ...ETSY_TEXT_MODEL, response_format: { type: "json_object" }, messages: [{ role: "system", content: prompt }] },
  );
  const content = response.choices?.[0]?.message?.content;
  if (!content) throw new Error("AI metin yanıtı boş");
  return JSON.parse(content) as T;
}

async function sharkImage(prompt: string, referenceUrl: string | undefined, ref: string): Promise<string> {
  if (!isSharkApiConfigured()) throw new Error("SHARKAPI_KEY eksik");
  for (let attempt = 0; attempt < 3; attempt++) {
    const clientRef = attempt === 0 ? ref : `${ref}:retry:${attempt}`;
    let job = await findJobByClientRef(clientRef).catch(() => null);
    if (!job) job = await createJob({ prompt, imageUrl: referenceUrl, clientRef });
    for (let poll = 0; poll < 90; poll++) {
      if (job.status === "done" && job.image_url?.startsWith("https://")) return job.image_url;
      if (job.status === "failed" || job.status === "expired") {
        const reason = job.error ?? "bilinmeyen hata";
        // SharkAPI occasionally reports a transient downloader 503 or an
        // internal 5xx even when the public media URL is healthy. Retry with a
        // new client reference so a failed job is not returned forever.
        if (attempt < 2 && (/image_download_failed|internal_error|503|temporar/i.test(reason))) break;
        throw new Error(`SharkAPI görsel işi ${job.status}: ${reason}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      job = await getJob(job.id);
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 2_000));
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

function normalizeIdea(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("tr-TR").replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

/** Same category + same concept subject always maps to the same global memory key. */
export function etsyIdeaKey(category: string, subCategory: string, subject: string): string {
  return createHash("sha256").update(`${normalizeIdea(category)}|${normalizeIdea(subCategory)}|${normalizeIdea(subject)}`).digest("hex");
}

async function generateConcept(input: {
  category: string;
  subCategory: string;
  runId: string;
  previousTitles?: string[];
  /** false: AI başarısızsa sabit listeye düşme, hata fırlat (USD mağazalar). */
  allowFallback?: boolean;
}): Promise<GeneratedConcept> {
  const profile = etsyProductPrompt(input.category, input.subCategory);
  const shape = `${profile.subject}; ${profile.detail}`;
  const [keywords, topSellers] = await Promise.all([
    goodKeywords(input.category, input.subCategory),
    topSellerTitles(input.category, input.subCategory),
  ]);
  const trend = topSellerHint(topSellers);
  console.info(`[etsy/produce] ${input.category} / ${input.subCategory}: fikir için ${topSellers.length} çok satana bakıldı`);
  if (isRadarConceptConfigured()) {
    try {
      const productDetail = profile.detail.includes(ETSY_SIMPLE_MANUFACTURING_GUIDANCE) ? profile.detail : `${profile.detail} ${ETSY_SIMPLE_MANUFACTURING_GUIDANCE}`;
      const radar = await fetchRadarConcept({ category: input.category, product: profile.subject, productDetail, avoid: input.previousTitles ?? [], keywords, trend });
      return { idea: assertSupplierFriendlyIdea(radar.idea), copy: radar.copy };
    } catch (error) {
      console.warn("[etsy/produce] Radar fikri alınamadı, yedek yola geçildi:", error instanceof Error ? error.message : String(error));
    }
  }
  try {
    const idea = await openaiJson<EtsyIdea>(`Invent one original Etsy product concept for ${shape}. Change the product's visible silhouette, pose, motif or geometry—not only the color, lighting or background—while keeping the product type and function. Select a materially different design family from the avoid list; for character-like products vary species and pose instead of repeating one character. The examples in any prior context are guidance only, not a fixed list to repeat. Never return a color-only or scene-only variation. ${ETSY_SIMPLE_MANUFACTURING_GUIDANCE} Avoid these ideas and product names: ${input.previousTitles?.join("; ") || "none"}. Return JSON: {"subject":"short unique product name","details":"specific visual description with a simple original silhouette, pose when relevant, one or two broad motifs, sturdy geometry, practical materials and a restrained color palette"}. The subject must be materially different from every item in the avoid list.${trend}`);
    const safeIdea = assertSupplierFriendlyIdea(idea);
    const copy = await openaiJson<Copy>(`Create Etsy SEO copy for ${shape}: ${safeIdea.subject}. Details: ${safeIdea.details}. Include relevant search terms naturally, such as ${profile.seo}. Return JSON with title (max 140 characters), description (plain text), and exactly 13 distinct lowercase tags (each max 20 characters). Do not claim materials or features absent from the description.${keywordHint(keywords)}`);
    return { idea: safeIdea, copy: parseEtsyCopy(JSON.stringify(copy)) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (input.allowFallback === false) throw new Error(`Etsy fikri alınamadı, hazır liste bu mağazada kapalı: ${message}`);
    console.warn("[etsy/produce] AI metin servisi kullanılamıyor, katalog metni seçildi:", message);
    const fallback = fallbackEtsyConcept(input.category, input.subCategory, input.runId, input.previousTitles);
    return { idea: { subject: fallback.subject, details: fallback.details }, copy: parseEtsyCopy(JSON.stringify(fallback.copy)) };
  }
}

/** Reserve the idea before any paid image generation starts. Unique DB key prevents cross-store reuse. */
async function reserveEtsyIdea(input: {
  category: string;
  subCategory: string;
  runId: string;
  previousTitles: string[];
  allowFallback: boolean;
}): Promise<ReservedIdea> {
  const remembered = await prisma.etsyIdea.findMany({
    where: { category: input.category, subCategory: input.subCategory },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { subject: true },
  });
  const previous = [...input.previousTitles, ...remembered.map((item) => item.subject)];
  for (let attempt = 0; attempt < 8; attempt++) {
    const concept = await generateConcept({ ...input, previousTitles: previous });
    const ideaKey = etsyIdeaKey(input.category, input.subCategory, concept.idea.subject);
    try {
      const row = await prisma.etsyIdea.create({
        data: {
          category: input.category,
          subCategory: input.subCategory,
          subject: concept.idea.subject,
          details: concept.idea.details,
          ideaKey,
          runId: input.runId,
        },
        select: { id: true },
      });
      return { ...concept, id: row.id };
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "P2002")) throw error;
      previous.push(concept.idea.subject);
    }
  }
  throw new Error("Yeni ve benzersiz Etsy fikri üretilemedi");
}

export interface EtsyDraftInput {
  category: string;
  subCategory: string;
  runId: string;
  previousTitles?: string[];
  referenceImage?: string | null;
  imageCount?: 5 | 10;
  imagePrompts?: string[];
  concept?: GeneratedConcept;
}

export function buildFirstImagePrompt(input: { category: string; imageCount: 5 | 10; shape: string; idea: EtsyIdea; imageDirection: string }): string {
  const build = (direction: string, details: string) => input.category === "3D"
    ? `Image 1 of ${input.imageCount}. Create an original, physically printable variation of the exact 3D product type shown in the attached approved reference. Use the reference for the product category, scale, material and functional structure only; do not copy its decorative design or colorway. Apply this reserved product idea as the visual design: ${input.idea.subject}. ${details}. Seller photo direction (camera, lighting and scene only): ${direction}. Ignore conflicting direction to copy decorative design, exact colors or unchanged appearance. The result must express the reserved idea, remain the same product type, with plausible geometry and complete product visible. No extra products, logos, text or watermark. EXACT product type, original idea variation.`
    : `Image 1 of ${input.imageCount}. Create an original Etsy product variation of ${input.shape}. If reference attached, use only for product type, function, approximate scale and material; do not copy decorative design, pattern, colors or style. Apply this reserved product idea: ${input.idea.subject}. ${details}. ${ETSY_SIMPLE_MANUFACTURING_GUIDANCE} Seller photo direction (camera, lighting and scene only): ${direction}. Ignore conflicting direction to copy exact appearance. Keep same product type and physical plausibility. No extra products, logos, text or watermark.`;
  const rules = input.category === "3D" ? `${ETSY_REAL_PHOTO_RULES} ${ETSY_PLA_SURFACE_RULES} ${ETSY_3D_PRINT_RULES}` : `${ETSY_REAL_PHOTO_RULES}`;
  return fitPrompt((direction, details) => `${build(direction, details)} ${rules}`, input.imageDirection, input.idea.details);
}

/** Kurallar ve ürün fikri kesilmez; PROMPT_MAX aşılırsa önce satıcı/sahne yönü, sonra idea.details kırpılır. */
function fitPrompt(build: (direction: string, details: string) => string, direction: string, details: string): string {
  let out = build(direction, details);
  if (out.length > PROMPT_MAX) {
    direction = direction.slice(0, Math.max(0, direction.length - (out.length - PROMPT_MAX)));
    out = build(direction, details);
  }
  if (out.length > PROMPT_MAX) {
    details = details.slice(0, Math.max(0, details.length - (out.length - PROMPT_MAX)));
    out = build(direction, details);
  }
  return out.slice(0, PROMPT_MAX);
}

export async function generateEtsyDraft(input: EtsyDraftInput): Promise<{ title: string; description: string; tags: string[]; images: string[] }> {
  if (input.category === "Digital") throw new Error("Dijital ürün üretimi henüz desteklenmiyor");
  if (input.category === "3D" && !input.referenceImage) throw new Error("3D katalog ürünü için onaylı referans görsel gerekli");
  const imageCount = input.imageCount ?? 5;
  if (!EtsyImagePromptsSchema.safeParse({ prompts: input.imagePrompts }).success || (input.imagePrompts?.length ?? 0) < imageCount) throw new Error(`${imageCount} görsel promptu gerekli`);
  const imagePrompts = input.imagePrompts as string[];
  const isBrooch = input.category === "Punch Needle" && input.subCategory === "Broş";
  const profile = etsyProductPrompt(input.category, input.subCategory);
  const shape = `${profile.subject}; ${profile.detail}`;
  const concept = input.concept ?? await generateConcept({ category: input.category, subCategory: input.subCategory, runId: input.runId, previousTitles: input.previousTitles });
  const { idea, copy } = concept;
  const reference = input.referenceImage || (isBrooch ? "https://leanautomation.pro/etsy/references/punch-brooch.jpg" : undefined);
  const firstPrompt = buildFirstImagePrompt({ category: input.category, imageCount, shape, idea, imageDirection: imagePrompts[0] });
  const firstRef = input.category === "3D" ? `etsy:${input.runId}:3d:0` : `etsy:${input.runId}:main`;
  const first = await sharkImage(firstPrompt, reference, firstRef);
  const mainImage = await permanentImage(first);
  const selected = imagePrompts.slice(1, imageCount);
  const additional: string[] = [];
  for (let i = 0; i < selected.length; i += 2) {
    const pair = await Promise.all(selected.slice(i, i + 2).map(async (scene, offset) => {
      const index = i + offset;
      const editPrompt = input.category === "3D"
        ? `Edit the first generated product image of ${profile.subject}. Use it as sole reference; keep EXACT shape, parts, openings, colors, proportions and surface. Photo direction: ${scene}. Change camera, lighting and surroundings only. No redesign, extra parts, text or watermark. ${ETSY_REAL_PHOTO_RULES} ${ETSY_PLA_SURFACE_RULES}`
        : `Edit this first generated image of ${profile.subject}. Keep product and physical features unchanged. Photo direction: ${scene}. Change camera, lighting and surroundings only. No text or watermark. ${ETSY_REAL_PHOTO_RULES}`;
      const image = await sharkImage(editPrompt, mainImage, input.category === "3D" ? `etsy:${input.runId}:3d:${index + 1}` : `etsy:${input.runId}:scene:${index}`);
      return permanentImage(image);
    }));
    additional.push(...pair);
  }
  return { ...copy, images: [mainImage, ...additional] };
}

/** One product per call; the idea is globally reserved before SharkAPI is called. */
export async function produceEtsyProduct(storeId: string, runId: string): Promise<string> {
  const store = await prisma.etsyStore.findUnique({ where: { id: storeId } });
  if (!store || store.status !== "active" || store.paymentStatus !== "paid" || (store.planExpiresAt && store.planExpiresAt <= new Date())) throw new Error("Aktif, ödenmiş Etsy mağazası bulunamadı");
  if (store.category === ETSY_CUSTOM_CATEGORY) throw new Error("Kendi Ürünlerim mağazasında üretim fotoğraf yükleme kuyruğundan yapılır");
  const productionSubCategory = await resolveProductionType(store, runId);
  const pricing = await prisma.etsyCatalogPrice.findUnique({ where: { category_subCategory: { category: store.category, subCategory: productionSubCategory } } });
  const price = await etsySalePrice(pricing, store.currency);
  if (!pricing?.active || !price || price <= 0) throw new Error("Kategori satış fiyatı tanımlı değil");
  if (store.category === "3D" && !pricing.referenceImage) throw new Error("3D katalog ürünü için onaylı referans görsel gerekli");
  const quota = await etsyQuota(store);
  if (quota.remaining === 0) throw new Error("Etsy paketinin bu dönemdeki ürün hakkı doldu");
  const previous = await prisma.etsyProduct.findMany({ where: { storeId }, orderBy: { createdAt: "desc" }, take: 40, select: { title: true } });
  const reserved = await reserveEtsyIdea({ category: store.category, subCategory: productionSubCategory, runId, previousTitles: previous.map((product) => product.title), allowFallback: store.currency !== "USD" });
  // Ürün oluşmadan hata olursa fikir serbest bırakılır; yoksa harcanmış sayılıp havuzdan boşuna eksilir.
  try {
    const { title, description, tags, images } = await generateEtsyDraft({
      category: store.category,
      subCategory: productionSubCategory,
      runId,
      concept: reserved,
      referenceImage: store.category === "3D" ? pricing.referenceImage : store.referenceImage,
      imageCount: etsyImageCount(store.extraImages),
      imagePrompts: resolveEtsyImagePrompts(store.category, productionSubCategory, store.subCategory === ETSY_MIXED_SUBCATEGORY ? [] : store.imagePrompts, etsyImageCount(store.extraImages)),
    });
    if ((await etsyQuota(store)).remaining === 0) throw new Error("Etsy paketinin ürün hakkı üretim sırasında doldu; görseller kontrol için saklandı");
    const product = await prisma.etsyProduct.create({
      data: {
        userId: store.userId, storeId: store.id, ideaId: reserved.id, title, description, tags, price, currency: store.currency, images,
        category: store.category, subCategory: productionSubCategory, status: "pending", uploadStatus: "waiting",
      },
    });
    return product.id;
  } catch (error) {
    await prisma.etsyIdea.deleteMany({ where: { id: reserved.id, product: { is: null } } }).catch((releaseError) => {
      console.error("[etsy/produce] Fikir serbest bırakılamadı:", releaseError instanceof Error ? releaseError.message : String(releaseError));
    });
    throw error;
  }
}
