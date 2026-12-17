import { etsy3dImagePrompts } from "@/lib/etsy/3d-image-prompts";
import { etsyProductPrompt } from "@/lib/etsy/product-prompts";
import { ETSY_MIXED_SUBCATEGORY, findCatalogCategory } from "@/lib/etsy-catalog";

/** Her fiziksel katalog türünün beş veya on ayrı görseli için Lean önerileri. */
export function suggestEtsyImagePrompts(category: string, subCategory: string, count: 5 | 10): string[] {
  if (category === "3D") {
    const resolved = subCategory === ETSY_MIXED_SUBCATEGORY
      ? findCatalogCategory(category)?.subCategories[0]
      : subCategory;
    return etsy3dImagePrompts(resolved ?? subCategory, count);
  }
  const product = etsyProductPrompt(category, subCategory);
  const identity = `Photograph the same ${product.subject}. Keep ${product.detail}. Do not invent another item, brand, material claim or included accessory. No text or watermark.`;
  const scenes = [
    "Main hero photograph on a quiet neutral backdrop, three-quarter angle, complete item visible, soft daylight.",
    "Second angle showing its real side or back and the construction details, with the same scale and color.",
    "Close detail view of the actual surface and workmanship, with the whole product still recognizable.",
    "Natural home setting that suits this item, with a restrained background and no distracting props.",
    "Alternative lifestyle composition in soft light, changing only the camera viewpoint and surroundings.",
    "Simple gift display without inventing packaging or additional pieces.",
    "Low angle photograph on a contrasting matte surface, preserving all product details.",
    "Daylight scale view beside one ordinary neutral prop, without obscuring the product.",
    "Clean editorial composition showing every piece in the set and its actual texture.",
    "Final alternate crop with gentle side light and the same product identity.",
  ];
  return scenes.slice(0, count).map((scene, index) => `Image ${index + 1} of ${count}. ${identity} ${scene}`);
}

/** Eski mağaza veya yeni 10 görsel yükseltmesinde eksik alanları Lean önerileriyle tamamlar. */
export function resolveEtsyImagePrompts(category: string, subCategory: string, stored: readonly string[], count: 5 | 10): string[] {
  const suggested = suggestEtsyImagePrompts(category, subCategory, count);
  const used = new Set<string>();
  return suggested.map((prompt, index) => {
    let selected = stored[index]?.trim() || prompt;
    if (used.has(selected.toLocaleLowerCase("tr-TR"))) selected = prompt;
    if (used.has(selected.toLocaleLowerCase("tr-TR"))) selected = `${prompt} Distinct camera composition ${index + 1}.`;
    used.add(selected.toLocaleLowerCase("tr-TR"));
    return selected;
  });
}
