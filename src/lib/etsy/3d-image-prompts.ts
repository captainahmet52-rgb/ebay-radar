import { ETSY_3D_PRODUCT_PROMPTS } from "@/lib/etsy/3d-product-prompts";
import { ETSY_SIMPLE_MANUFACTURING_GUIDANCE } from "@/lib/etsy/manufacturing-guidance";

type SceneContext = { setting: string; use: string };

function sceneContext(name: string): SceneContext {
  const lower = name.toLocaleLowerCase("tr-TR");
  if (/bralet|korse|çanta|takı|yüzük|küpe|kolye|bileklik|toka|saç bandı|parfüm/.test(lower)) {
    return { setting: "a clean fashion or vanity display", use: "on a neutral mannequin or flat lay suited to the item" };
  }
  if (/t-şört baskı/.test(lower)) {
    return { setting: "a tidy home fabric printing workspace", use: "beside a plain shirt and the tools visible in the reference" };
  }
  if (/duvar|kapı isimliği|kanca|askılığı|askısı|raf|madalya/.test(lower)) {
    return { setting: "a simple interior wall", use: "mounted in the same orientation and with the same visible attachment design" };
  }
  if (/saksı|bitki|çiçek|bahçe|kuş|sincap|vazo/.test(lower)) {
    return { setting: "a bright plant shelf or sheltered garden scene", use: "with a plant or natural prop only when it does not hide the item" };
  }
  if (/sabun|diş fırça|banyo|tıraş|pamuk/.test(lower)) {
    return { setting: "a clean bathroom shelf", use: "beside ordinary bathroom props without making hygiene claims" };
  }
  if (/peçete|yumurta|kaşık|çay|kürdan|kurabiye|kâğıt havlu|meyve|şarap|kupa|muz|bardak|tarif/.test(lower)) {
    return { setting: "a bright kitchen or dining table", use: "near food or tableware without claiming food-contact safety" };
  }
  if (/oyun|topaç|oyuncak|istif|figür seti|kukla|denge taşları/.test(lower)) {
    return { setting: "a clear tabletop play or display area", use: "arranged so every piece from the reference remains visible" };
  }
  return { setting: "a restrained home desk or shelf", use: "in its normal display or storage position" };
}

/** Onaylı ürün referansından ilk görseli ve devamındaki sahne yönlerini üretmek için promptlar. */
export function etsy3dImagePrompts(name: string, count: 5 | 10): string[] {
  if (!(name in ETSY_3D_PRODUCT_PROMPTS)) throw new Error(`3D görsel promptu eksik: ${name}`);
  const profile = ETSY_3D_PRODUCT_PROMPTS[name as keyof typeof ETSY_3D_PRODUCT_PROMPTS];
  const { setting, use } = sceneContext(name);
  const identity = firstReferenceGuard(profile.subject);
  const scenes = [
    `Hero product photograph on a clean neutral background. Front three-quarter view, entire ${profile.subject} visible, soft studio lighting.`,
    `Second product photograph from a different camera angle. Show the back or side geometry that is actually visible or inferable from the reference, on a neutral surface.`,
    `Close detail photograph of the same ${profile.subject}. Emphasize the real printed surface and visible functional features, with the complete item still recognizable.`,
    `Lifestyle photograph in ${setting}. Show the exact ${profile.subject} ${use}, in natural daylight.`,
    `Another distinct lifestyle composition in ${setting}. Keep the ${profile.subject} unobstructed and accurately sized; change only background props and camera viewpoint.`,
    `Minimal gift-ready studio arrangement of the same ${profile.subject}; no extra product copies or packaging claims.`,
    `Photograph on a softly contrasting matte backdrop, with the same product shown from a low oblique angle.`,
    `Natural daylight photograph emphasizing scale with one ordinary neutral prop, without changing the product.`,
    `Clean editorial photograph in ${setting}, with the product centered and all set pieces visible.`,
    `Final alternate product photograph with soft side lighting and a different crop, preserving every visible feature of the reference.`,
  ];
  return scenes.slice(0, count).map((scene, index) =>
    `Image ${index + 1} of ${count}. ${index === 0 ? identity : referenceGuard(profile.subject)} ${scene}`,
  );
}

function referenceGuard(subject: string): string {
  return `Use the first generated image as the sole product reference for the EXACT ${subject}. Keep that generated product's shape, part count, openings, colors, texture, proportions and visible material unchanged. Change only the camera, lighting and surroundings. Do not redesign, recolor, add parts or invent features. No text, logos or watermark.`;
}

function firstReferenceGuard(subject: string): string {
  return `Use the attached approved reference only to identify the EXACT product type ${subject}, its functional structure, approximate scale and physically printable material. Do not copy its decorative design, pattern, colors or style. Create the reserved product idea as an original, simple supplier-friendly design. ${ETSY_SIMPLE_MANUFACTURING_GUIDANCE} No text, logos or watermark.`;
}

/** Kullanıcı promptu kullanılırken ürün kimliği her görselde sunucu tarafında korunur. */
export function etsy3dProductionPrompts(name: string, prompts: string[], count: 5 | 10): string[] {
  if (!(name in ETSY_3D_PRODUCT_PROMPTS)) throw new Error(`3D görsel promptu eksik: ${name}`);
  if (prompts.length < count || prompts.slice(0, count).some((prompt) => !prompt.trim())) {
    throw new Error(`${count} görsel için ${count} prompt gerekli`);
  }
  const subject = ETSY_3D_PRODUCT_PROMPTS[name as keyof typeof ETSY_3D_PRODUCT_PROMPTS].subject;
  return prompts.slice(0, count).map((prompt, index) =>
    `Image ${index + 1} of ${count}. Photo direction: ${prompt.trim()} ${index === 0 ? firstReferenceGuard(subject) : referenceGuard(subject)}`,
  );
}
