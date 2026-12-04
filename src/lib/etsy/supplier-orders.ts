// Etsy siparişi → kargo etiketi → tedarikçi. Satıcı ve tedarikçi tarafı.
//
// 1) Satıcı ürün türünü seçer, kargo seçeneğini görür, KARGO ücretini öder
//    (cüzdan) → platformun Ship to More hesabından etiket + takip no alınır.
// 2) Satıcı TEDARİKÇİ ücretini öder → sipariş kategorinin en boş tedarikçisine,
//    etiket + ürün görseli + satıcının görselleriyle gider.
// 3) Tedarikçi üretir ve kargolar. Takip numarasını Etsy'ye satıcı girer.
// Para hareketleri koşullu updateMany kapılarıyla tek sefer yapılır (çift tahsil/iade yok).

import { prisma } from "@/lib/prisma";
import { etsyflowAdmin } from "@/lib/etsyflow";
import { convertCurrency } from "@/lib/exchange-rate";
import { missingAddressFields, type ShippingAddress } from "@/lib/etsy/order-parse";
import {
  DESIGN_MAX_FILES,
  OPEN_STATUSES,
  canForward,
  canSupplierMove,
  checkUpload,
  costTryToUsd,
  parcelOf,
  pickSupplier,
  roundUsd,
  safeFileName,
  type SupplierStatus,
} from "@/lib/etsy/supplier-core";
import {
  ShipToMoreError,
  createShipment,
  fetchLabel,
  isShipToMoreConfigured,
  quotePrices,
  type PriceOption,
} from "@/lib/shiptomore";

export class SupplierFlowError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
    this.name = "SupplierFlowError";
  }
}

// ── Ortak ────────────────────────────────────────────────────────────────────

async function loadShopOrder(id: string, etsyProfileId: string) {
  const order = await prisma.etsyShopOrder.findFirst({ where: { id, etsyProfileId } });
  if (!order) throw new SupplierFlowError("Sipariş bulunamadı", 404);
  return order;
}

async function loadType(typeId: string) {
  const type = await prisma.etsyProductType.findFirst({ where: { id: typeId, active: true } });
  if (!type || !canForward(type)) throw new SupplierFlowError("Ürün türü bulunamadı ya da fiyatı girilmemiş", 404);
  const parcel = parcelOf(type);
  if (!parcel) throw new SupplierFlowError("Bu ürün türünün ağırlık/ölçüsü girilmemiş — yöneticiye bildir", 409);
  return { type, parcel };
}

function addressOf(raw: unknown): ShippingAddress {
  const address = raw as ShippingAddress | null;
  const missing = missingAddressFields(address);
  if (missing.length) throw new SupplierFlowError(`Siparişte alıcı bilgisi eksik: ${missing.join(", ")}`, 409);
  return address as ShippingAddress;
}

async function toUsd(amount: number, currency: string): Promise<number> {
  return roundUsd(await convertCurrency(amount, currency, "USD"));
}

async function supplierCostUsd(costTry: number | null): Promise<number> {
  const rate = await convertCurrency(1, "USD", "TRY");
  const usd = costTryToUsd(costTry, rate);
  if (usd === null) throw new SupplierFlowError("Tedarikçi fiyatı hesaplanamadı", 409);
  return usd;
}

async function candidatesFor() {
  const suppliers = await prisma.user.findMany({
    where: { role: "supplier", supplierCategory: { not: null } },
    select: { id: true, supplierCategory: true },
    take: 200,
  });
  const open = await prisma.etsySupplierOrder.groupBy({
    by: ["supplierUserId"],
    where: { status: { in: OPEN_STATUSES }, supplierUserId: { in: suppliers.map((s) => s.id) } },
    _count: { _all: true },
  });
  const counts = new Map(open.map((o) => [o.supplierUserId, o._count._all]));
  return suppliers.map((s) => ({ ...s, openOrders: counts.get(s.id) ?? 0 }));
}

/** Cüzdandan düş (yetersizse hata → işlem geri alınır). */
async function charge(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  userId: string,
  amountUsd: number,
  type: string,
  refId: string,
  note: string
) {
  const paid = await tx.user.updateMany({
    where: { id: userId, creditBalanceUsd: { gte: amountUsd } },
    data: { creditBalanceUsd: { decrement: amountUsd } },
  });
  if (paid.count === 0) throw new SupplierFlowError(`Bakiyen yetersiz — gereken $${amountUsd.toFixed(2)}`, 402);
  await tx.creditTransaction.create({ data: { userId, amountUsd: -amountUsd, type, refId, note: note.slice(0, 200) } });
}

/** EtsyFlow sipariş durumunu eşitler (varsa; başarısız olursa akış durmaz). */
async function mirrorEtsyStatus(receiptId: string, status: "preparing" | "shipped"): Promise<void> {
  try {
    const { error } = await etsyflowAdmin().from("orders").update({ status }).eq("etsy_order_id", receiptId);
    if (error) console.warn(`[etsy-supplier] EtsyFlow durumu yazılamadı ${receiptId}: ${error.message}`);
  } catch (err) {
    console.warn(`[etsy-supplier] EtsyFlow durumu yazılamadı ${receiptId}: ${(err as Error).message}`);
  }
}

// ── Satıcı: kargo ────────────────────────────────────────────────────────────

export interface ShippingQuote {
  options: (PriceOption & { priceUsd: number })[];
  costUsd: number;
  hasSupplier: boolean;
}

async function optionsInUsd(country: string, parcel: NonNullable<ReturnType<typeof parcelOf>>) {
  const options = await quotePrices(country, parcel);
  return Promise.all(options.slice(0, 6).map(async (o) => ({ ...o, priceUsd: await toUsd(o.price, o.currency) })));
}

export async function quoteShipping(etsyProfileId: string, shopOrderId: string, typeId: string): Promise<ShippingQuote> {
  if (!isShipToMoreConfigured()) throw new SupplierFlowError("Kargo sistemi henüz bağlanmadı — yönetici kuruyor", 503);
  const order = await loadShopOrder(shopOrderId, etsyProfileId);
  const address = addressOf(order.address);
  const { type, parcel } = await loadType(typeId);
  const [options, costUsd, candidates] = await Promise.all([
    optionsInUsd(address.country, parcel),
    supplierCostUsd(type.costTry),
    candidatesFor(),
  ]);
  if (!options.length) throw new SupplierFlowError("Bu ülkeye kargo seçeneği bulunamadı", 409);
  return { options, costUsd, hasSupplier: pickSupplier(candidates, type.category) !== null };
}

export interface PayShippingInput {
  userId: string;
  etsyProfileId: string;
  shopOrderId: string;
  typeId: string;
  provider: string;
  service: string;
}

/** Kargo ücretini alır, etiketi oluşturur. Kargo sistemi kesin reddederse para iade edilir. */
export async function payShipping(input: PayShippingInput): Promise<{ id: string; trackingNumber: string | null }> {
  if (!isShipToMoreConfigured()) throw new SupplierFlowError("Kargo sistemi henüz bağlanmadı — yönetici kuruyor", 503);
  const order = await loadShopOrder(input.shopOrderId, input.etsyProfileId);
  const address = addressOf(order.address);
  const { type, parcel } = await loadType(input.typeId);
  // Fiyat istemciden alınmaz: sunucu yeniden sorar
  const chosen = (await optionsInUsd(address.country, parcel)).find(
    (o) => o.provider === input.provider && o.service === input.service
  );
  if (!chosen) throw new SupplierFlowError("Seçilen kargo seçeneği artık yok, tekrar seç", 409);

  // İptal edilip iadesi tamamlanmış eski kayıt yeniden denemeyi engellemesin
  await prisma.etsySupplierOrder.deleteMany({
    where: { shopOrderId: order.id, status: "cancelled", shippingChargedUsd: null, chargedUsd: null },
  });

  let row: { id: string };
  try {
    row = await prisma.$transaction(async (tx) => {
      const created = await tx.etsySupplierOrder.create({
        data: {
          shopOrderId: order.id,
          sellerUserId: input.userId,
          productTypeId: type.id,
          category: type.category,
          typeName: type.name,
          productTitle: order.productTitle,
          productImage: order.productImage,
          shippingUsd: chosen.priceUsd,
          shippingChargedUsd: chosen.priceUsd,
          carrier: `${chosen.provider} · ${chosen.service}`,
        },
        select: { id: true },
      });
      await charge(tx, input.userId, chosen.priceUsd, "etsy_shipping", created.id, `Etsy kargo etiketi — ${order.productTitle}`);
      return created;
    });
  } catch (err) {
    if ((err as { code?: string })?.code === "P2002") throw new SupplierFlowError("Bu siparişin kargosu zaten başlatıldı", 409);
    throw err;
  }

  try {
    const shipment = await createShipment({
      reference: row.id,
      option: chosen,
      address,
      parcel,
      description: order.productTitle,
      valueUsd: order.currency && order.total ? await toUsd(order.total, order.currency).catch(() => 10) : 10,
      quantity: order.quantity,
      sku: `LEAN-${type.id.slice(-8)}`,
      fallbackEmail: process.env.SHIPTOMORE_FALLBACK_EMAIL ?? "",
      fallbackPhone: process.env.SHIPTOMORE_FALLBACK_PHONE ?? "",
    });
    const label = shipment.labelPdf ?? (await fetchLabel(shipment.id).catch(() => null));
    await prisma.etsySupplierOrder.update({
      where: { id: row.id },
      data: {
        status: "label_ready",
        shipmentId: shipment.id,
        trackingNumber: shipment.trackingNumber,
        carrier: shipment.carrier,
        error: null,
        ...(label ? { files: { create: { kind: "label", mime: "application/pdf", name: `etiket-${row.id.slice(-6)}.pdf`, data: label } } } : {}),
      },
    });
    return { id: row.id, trackingNumber: shipment.trackingNumber };
  } catch (err) {
    if (err instanceof ShipToMoreError && err.rejected) {
      await refundShipping(row.id, "Kargo sistemi gönderiyi kabul etmedi");
      await prisma.etsySupplierOrder.deleteMany({ where: { id: row.id, shippingChargedUsd: null } });
      throw new SupplierFlowError(`${err.message} — kargo ücretin iade edildi`, 502);
    }
    // Belirsiz (zaman aşımı): gönderi oluşmuş olabilir → para iade edilmez, admin bakar
    await prisma.etsySupplierOrder.update({ where: { id: row.id }, data: { error: (err as Error).message.slice(0, 500) } });
    throw new SupplierFlowError("Kargo sistemi cevap vermedi. Paran güvende; yönetici kontrol edip etiketini ya da iadeni yapacak.", 502);
  }
}

/** Kargo ücretini iade eder (tek sefer: shippingChargedUsd kapısı). */
export async function refundShipping(id: string, reason: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const row = await tx.etsySupplierOrder.findUnique({ where: { id }, select: { sellerUserId: true, shippingChargedUsd: true } });
    const amount = row?.shippingChargedUsd ?? 0;
    if (!row || amount <= 0) return 0;
    const gate = await tx.etsySupplierOrder.updateMany({ where: { id, shippingChargedUsd: amount }, data: { shippingChargedUsd: null } });
    if (gate.count === 0) return 0;
    await tx.user.update({ where: { id: row.sellerUserId }, data: { creditBalanceUsd: { increment: amount } } });
    await tx.creditTransaction.create({ data: { userId: row.sellerUserId, amountUsd: amount, type: "refund", refId: id, note: `Etsy kargo iadesi — ${reason}`.slice(0, 200) } });
    return amount;
  });
}

/** Etiket oluşturma anında gelmediyse sonradan almayı dener. */
export async function refreshLabel(userId: string, id: string): Promise<boolean> {
  const row = await prisma.etsySupplierOrder.findFirst({
    where: { id, sellerUserId: userId },
    select: { shipmentId: true, files: { where: { kind: "label" }, select: { id: true } } },
  });
  if (!row) throw new SupplierFlowError("Sipariş bulunamadı", 404);
  if (row.files.length) return true;
  if (!row.shipmentId) return false;
  const label = await fetchLabel(row.shipmentId).catch(() => null);
  if (!label) return false;
  await prisma.etsySupplierFile.create({ data: { orderId: id, kind: "label", mime: "application/pdf", name: `etiket-${id.slice(-6)}.pdf`, data: label } });
  return true;
}

// ── Satıcı: tedarikçiye gönder ───────────────────────────────────────────────

export interface UploadedFile {
  name: string;
  bytes: Uint8Array;
}

function prepareDesigns(designs: UploadedFile[]) {
  if (designs.length > DESIGN_MAX_FILES) throw new SupplierFlowError(`En fazla ${DESIGN_MAX_FILES} görsel yüklenebilir`);
  return designs.map((f) => {
    const check = checkUpload("design", f.bytes);
    if (!check.ok) throw new SupplierFlowError(check.error);
    return { kind: "design", mime: check.mime, name: safeFileName(f.name, check.mime), data: Buffer.from(f.bytes) };
  });
}

/** Tedarikçi ücretini alır ve siparişi tedarikçiye gönderir. */
export async function forwardToSupplier(input: {
  userId: string;
  id: string;
  note: string | null;
  designs: UploadedFile[];
}): Promise<void> {
  const files = prepareDesigns(input.designs);
  const row = await prisma.etsySupplierOrder.findFirst({
    where: { id: input.id, sellerUserId: input.userId },
    select: { status: true, category: true, productTypeId: true, productTitle: true, shopOrder: { select: { receiptId: true } } },
  });
  if (!row) throw new SupplierFlowError("Sipariş bulunamadı", 404);
  if (row.status !== "label_ready") throw new SupplierFlowError("Önce kargo etiketi hazır olmalı", 409);
  const type = row.productTypeId ? await prisma.etsyProductType.findUnique({ where: { id: row.productTypeId } }) : null;
  const costUsd = await supplierCostUsd(type?.costTry ?? null);
  const supplier = pickSupplier(await candidatesFor(), row.category);
  if (!supplier) throw new SupplierFlowError(`${row.category} kategorisinde henüz tedarikçi yok — yöneticiye bildir`, 409);

  await prisma.$transaction(async (tx) => {
    const gate = await tx.etsySupplierOrder.updateMany({
      where: { id: input.id, sellerUserId: input.userId, status: "label_ready" },
      data: { status: "sent", supplierUserId: supplier.id, costUsd, chargedUsd: costUsd, note: input.note, forwardedAt: new Date() },
    });
    if (gate.count === 0) throw new SupplierFlowError("Sipariş az önce değişti, sayfayı yenile", 409);
    await charge(tx, input.userId, costUsd, "etsy_supplier", input.id, `Etsy siparişi tedarikçiye — ${row.productTitle}`);
    if (files.length) await tx.etsySupplierFile.createMany({ data: files.map((f) => ({ ...f, orderId: input.id })) });
  });
  await mirrorEtsyStatus(row.shopOrder.receiptId, "preparing");
}

// ── Tedarikçi ────────────────────────────────────────────────────────────────

export async function isSupplier(userId: string): Promise<{ category: string | null } | null> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, supplierCategory: true } });
  return u?.role === "supplier" ? { category: u.supplierCategory } : null;
}

export async function supplierQueue(supplierUserId: string) {
  return prisma.etsySupplierOrder.findMany({
    where: { supplierUserId, status: { in: ["sent", "in_production", "shipped"] } },
    orderBy: [{ status: "desc" }, { forwardedAt: "asc" }],
    take: 300,
    select: {
      id: true,
      productTitle: true,
      productImage: true,
      category: true,
      typeName: true,
      note: true,
      status: true,
      trackingNumber: true,
      carrier: true,
      forwardedAt: true,
      shippedAt: true,
      files: { select: { id: true, kind: true, name: true } },
    },
  });
}

/** Tedarikçi durum günceller (yalnız kendisine atanmış siparişte, izinli geçişle). */
export async function supplierMove(supplierUserId: string, id: string, to: SupplierStatus): Promise<void> {
  const row = await prisma.etsySupplierOrder.findFirst({
    where: { id, supplierUserId },
    select: { status: true, shopOrder: { select: { receiptId: true } } },
  });
  if (!row) throw new SupplierFlowError("Sipariş bulunamadı", 404);
  if (!canSupplierMove(row.status, to)) throw new SupplierFlowError("Bu adım şu an yapılamaz", 409);
  const res = await prisma.etsySupplierOrder.updateMany({
    where: { id, supplierUserId, status: row.status },
    data: to === "shipped" ? { status: to, shippedAt: new Date() } : { status: to },
  });
  if (res.count === 0) throw new SupplierFlowError("Sipariş az önce değişti, sayfayı yenile", 409);
  if (to === "shipped") await mirrorEtsyStatus(row.shopOrder.receiptId, "shipped");
}

// ── Dosya erişimi ────────────────────────────────────────────────────────────

/** Satıcı (sahibi), atanmış tedarikçi ya da admin indirebilir. */
export async function readFileFor(fileId: string, userId: string, isAdmin: boolean) {
  const file = await prisma.etsySupplierFile.findUnique({
    where: { id: fileId },
    select: { mime: true, name: true, data: true, order: { select: { sellerUserId: true, supplierUserId: true } } },
  });
  if (!file) return null;
  const allowed = isAdmin || file.order.sellerUserId === userId || file.order.supplierUserId === userId;
  return allowed ? file : null;
}
