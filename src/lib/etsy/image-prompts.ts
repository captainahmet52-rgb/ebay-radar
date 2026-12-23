import { etsy3dImagePrompts } from "@/lib/etsy/3d-image-prompts";
import { etsyProductPrompt } from "@/lib/etsy/product-prompts";
import { ETSY_CUSTOM_CATEGORY, ETSY_MIXED_SUBCATEGORY, findCatalogCategory } from "@/lib/etsy-catalog";
import { ETSY_SIMPLE_MANUFACTURING_GUIDANCE } from "@/lib/etsy/manufacturing-guidance";

/** Her fiziksel katalog türünün beş veya on ayrı görseli için Lean önerileri. */
export function suggestEtsyImagePrompts(category: string, subCategory: string, count: 5 | 10): string[] {
  if (category === ETSY_CUSTOM_CATEGORY) {
    const scenes = [
      "Hero product photograph on a clean neutral background, front three-quarter view, entire product visible, soft studio light.",
      "Second product photograph from a different camera angle, showing the real side or back details without changing the product.",
      "Close detail photograph emphasizing the product's actual material, texture and workmanship, with the complete item recognizable.",
      "Natural lifestyle photograph showing the product in its intended use, with a restrained background and no distracting props.",
      "Alternative gift-ready composition with soft daylight, changing only the camera viewpoint and surroundings.",
      "Minimal editorial photograph on a matte backdrop, preserving every visible product feature.",
      "Low oblique angle product photograph with soft side lighting and the complete item unobstructed.",
      "Scale photograph beside one ordinary neutral prop, without hiding or changing any part of the product.",
      "Clean shelf or tabletop composition with natural daylight and the same product identity.",
      "Final alternate crop with gentle studio light, keeping the original product shape, color and texture unchanged.",
    ];
    return scenes.slice(0, count).map((scene, index) => `Image ${index + 1} of ${count}. Use the seller's uploaded product photo as the exact product reference. ${scene} No redesign, recolor, extra parts, text, logos or watermark.`);
  }
  if (subCategory === ETSY_MIXED_SUBCATEGORY) {
    const first = findCatalogCategory(category)?.subCategories[0];
    if (!first) throw new Error(`Bilinmeyen Etsy kategorisi: ${category}`);
    return suggestEtsyImagePrompts(category, first, count);
  }
  if (category === "3D") {
    return etsy3dImagePrompts(subCategory, count);
  }
  const product = etsyProductPrompt(category, subCategory);
  const identity = `Use the approved reference only to understand the product type, function and material of the ${product.subject}. Apply the reserved product idea as an original, simple supplier-friendly design; do not copy decorative details, patterns, colors or style. ${ETSY_SIMPLE_MANUFACTURING_GUIDANCE} Do not invent another item, brand, material claim or included accessory. No text or watermark.`;
  const scenes = [
    "Main hero photograph in an ordinary lived-in home, three-quarter angle, complete item visible, natural window light.",
    "Second angle showing its real side or back and the construction details, with the same scale and color.",
    "Close detail view of the actual surface and workmanship, with the whole product still recognizable.",
    "Natural home setting that suits this item, with a restrained background and no distracting props.",
    "Alternative lifestyle composition in a real home with natural window light, changing only the camera viewpoint and surroundings.",
    "Simple gift display without inventing packaging or additional pieces.",
    "Low angle photograph on an ordinary home surface, preserving all product details in natural window light.",
    "Daylight scale view beside one ordinary neutral prop, without obscuring the product.",
    "Everyday home composition showing every piece in the set and its actual texture.",
    "Final alternate crop with soft window light and the same product identity.",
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
