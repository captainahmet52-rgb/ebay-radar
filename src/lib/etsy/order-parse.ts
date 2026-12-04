// Etsy sipariş verisini ayrıştırma — saf (DB/ağ yok, test edilir).
//
// Eklenti, satıcının girişli oturumuyla Etsy'nin kendi sipariş sayfasının kullandığı
// veriyi HAM olarak gönderir; ayrıştırma burada yapılır. Etsy alan adlarını
// değiştirirse yalnız bu dosya güncellenir (VDS'lerdeki eklentiye dokunulmaz).
// Veri yapısı kesin bilinmediği için ayrıştırıcı toleranslıdır: sipariş gibi duran
// nesneleri arar, alanları bilinen adlarından toplar.

export interface ShippingAddress {
  name: string;
  street: string;
  street2: string | null;
  city: string;
  state: string | null;
  zip: string;
  country: string; // ISO-2
  phone: string | null;
  email: string | null;
}

export interface ParsedOrder {
  receiptId: string;
  buyerName: string | null;
  total: number | null;
  currency: string | null;
  productTitle: string;
  productImage: string | null;
  listingId: string | null;
  quantity: number;
  address: ShippingAddress | null;
  etsyStatus: string | null;
  orderedAt: Date | null;
}

type Obj = Record<string, unknown>;

const MAX_DEPTH = 8;
const MAX_ORDERS = 200;
const ORDER_ID_KEYS = ["receipt_id", "order_id", "receiptId", "orderId"];

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
};

/** Nesnede (derinlemesine, sınırlı) ilk eşleşen anahtarın değeri. */
function findDeep(o: unknown, keys: string[], depth = 0): unknown {
  if (depth > 4 || o === null || typeof o !== "object") return undefined;
  if (Array.isArray(o)) {
    for (const item of o) {
      const v = findDeep(item, keys, depth + 1);
      if (v !== undefined) return v;
    }
    return undefined;
  }
  for (const k of keys) if (k in o && (o as Obj)[k] !== null && (o as Obj)[k] !== "") return (o as Obj)[k];
  for (const v of Object.values(o)) {
    const found = findDeep(v, keys, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Para: 12.5 | "12.50" | {amount: 1250, divisor: 100, currency_code} */
function readMoney(v: unknown): { amount: number | null; currency: string | null } {
  if (isObj(v)) {
    const raw = Number(v.amount ?? v.value);
    const divisor = Number(v.divisor ?? 1) || 1;
    const currency = str(v.currency_code ?? v.currency);
    return { amount: Number.isFinite(raw) ? Math.round((raw / divisor) * 100) / 100 : null, currency };
  }
  const n = Number(v);
  return { amount: Number.isFinite(n) && v !== null && v !== "" ? n : null, currency: null };
}

function readDate(v: unknown): Date | null {
  const n = Number(v);
  if (Number.isFinite(n) && n > 1e9) return new Date(n < 1e12 ? n * 1000 : n);
  if (typeof v === "string") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Adres gibi duran nesne: şehir + posta kodu + sokak satırı. */
function looksLikeAddress(o: Obj): boolean {
  const has = (ks: string[]) => ks.some((k) => str(o[k]));
  return has(["city"]) && has(["zip", "postal_code", "zipcode"]) && has(["first_line", "address_line1", "street", "line1"]);
}

function findAddressObject(o: unknown, depth = 0): Obj | null {
  if (depth > 5 || o === null || typeof o !== "object") return null;
  if (Array.isArray(o)) {
    for (const item of o) {
      const a = findAddressObject(item, depth + 1);
      if (a) return a;
    }
    return null;
  }
  if (looksLikeAddress(o as Obj)) return o as Obj;
  for (const v of Object.values(o)) {
    const a = findAddressObject(v, depth + 1);
    if (a) return a;
  }
  return null;
}

export function normalizeAddress(raw: unknown, fallbackName: string | null = null): ShippingAddress | null {
  if (!isObj(raw)) return null;
  const pick = (...ks: string[]) => {
    for (const k of ks) {
      const v = str(raw[k]);
      if (v) return v;
    }
    return null;
  };
  const country = pick("country_iso", "country_code", "iso_country_code", "country");
  const address: ShippingAddress = {
    name: pick("name", "full_name", "recipient_name") ?? fallbackName ?? "",
    street: pick("first_line", "address_line1", "street", "line1") ?? "",
    street2: pick("second_line", "address_line2", "street2", "line2"),
    city: pick("city") ?? "",
    state: pick("state", "state_code", "region", "province"),
    zip: pick("zip", "postal_code", "zipcode") ?? "",
    country: country && /^[a-z]{2}$/i.test(country) ? country.toUpperCase() : "",
    phone: pick("phone", "phone_number"),
    email: pick("email"),
  };
  return address.street && address.city && address.zip ? address : null;
}

/** Kargo etiketi için eksik adres alanları (boşsa adres tamam). */
export function missingAddressFields(a: ShippingAddress | null): string[] {
  if (!a) return ["adres"];
  const missing: string[] = [];
  if (!a.name) missing.push("alıcı adı");
  if (!a.street) missing.push("sokak");
  if (!a.city) missing.push("şehir");
  if (!a.zip) missing.push("posta kodu");
  if (!a.country) missing.push("ülke");
  return missing;
}

function parseOne(o: Obj): ParsedOrder | null {
  const receiptId = str(ORDER_ID_KEYS.map((k) => o[k]).find((v) => str(v)));
  if (!receiptId || !/^\d{4,20}$/.test(receiptId)) return null;
  const title = str(findDeep(o, ["title", "listing_title", "product_title"]));
  if (!title) return null;
  const buyerName = str(findDeep(o, ["buyer_name", "real_name", "display_name"])) ?? str((isObj(o.buyer) ? o.buyer : {}).name);
  const money = readMoney(findDeep(o, ["grandtotal", "grand_total", "total_cost", "order_total", "total_price", "total"]));
  const image = str(findDeep(o, ["image_url_fullxfull", "image_url_570xN", "image_url", "url_570xN", "url_fullxfull", "thumbnail_url"]));
  const qty = Number(findDeep(o, ["quantity"]));
  const addressObj = findAddressObject(o);
  return {
    receiptId,
    buyerName,
    total: money.amount,
    currency: money.currency ?? str(findDeep(o, ["currency_code"])),
    productTitle: title.slice(0, 300),
    productImage: image && /^https:\/\//.test(image) ? image : null,
    listingId: str(findDeep(o, ["listing_id"])),
    quantity: Number.isInteger(qty) && qty > 0 ? Math.min(qty, 99) : 1,
    address: normalizeAddress(addressObj, buyerName),
    etsyStatus: str(findDeep(o, ["order_state", "status", "state"])),
    orderedAt: readDate(findDeep(o, ["order_date", "created_timestamp", "create_date", "creation_tsz", "created"])),
  };
}

/** Ham veriden siparişler (aynı sipariş bir kez). */
export function parseEtsyOrders(payload: unknown): ParsedOrder[] {
  const found = new Map<string, ParsedOrder>();
  const walk = (node: unknown, depth: number) => {
    if (found.size >= MAX_ORDERS || depth > MAX_DEPTH || node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    if (ORDER_ID_KEYS.some((k) => k in node)) {
      const parsed = parseOne(node as Obj);
      if (parsed && !found.has(parsed.receiptId)) {
        found.set(parsed.receiptId, parsed);
        return;
      }
    }
    for (const v of Object.values(node)) walk(v, depth + 1);
  };
  walk(payload, 0);
  return [...found.values()];
}

/** Verinin YAPISI (anahtar adları + tür, değer yok) — ayrıştırıcıyı ayarlamak için saklanır. */
export function shapeOf(v: unknown, depth = 0): unknown {
  if (depth > 6) return "…";
  if (Array.isArray(v)) return v.length ? [shapeOf(v[0], depth + 1)] : [];
  if (isObj(v)) {
    const out: Obj = {};
    for (const k of Object.keys(v).slice(0, 60)) out[k] = shapeOf(v[k], depth + 1);
    return out;
  }
  return v === null ? "null" : typeof v;
}
