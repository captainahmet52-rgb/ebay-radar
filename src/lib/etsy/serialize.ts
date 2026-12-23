import type { EtsyProduct, EtsyShopOrder, EtsyStore } from "@prisma/client";
import type { EtsyOrder, EtsyProduct as EtsyProductView, EtsyStore as EtsyStoreView } from "@/types/etsyflow";

export function etsyStoreView(store: EtsyStore): EtsyStoreView {
  return {
    id: store.id,
    user_id: store.userId,
    name: store.name,
    store_number: null,
    category: store.category,
    sub_category: store.subCategory,
    product_types: store.productTypes,
    currency: store.currency,
    status: store.status,
    client_id: store.clientId,
    payment_status: store.paymentStatus,
    plan: store.plan,
    extra_images: store.extraImages,
    image_prompts: store.imagePrompts,
    plan_expires_at: store.planExpiresAt?.toISOString() ?? null,
    automation_active: store.automationActive,
    interval_hours: store.intervalHours,
    next_run_at: store.nextRunAt?.toISOString() ?? null,
    created_at: store.createdAt.toISOString(),
    updated_at: store.updatedAt.toISOString(),
  };
}

export function etsyProductView(product: EtsyProduct): EtsyProductView {
  return {
    id: product.id,
    user_id: product.userId,
    store_id: product.storeId,
    title: product.title,
    description: product.description,
    tags: product.tags,
    currency: product.currency,
    price: product.price,
    category: product.category,
    sub_category: product.subCategory,
    images: product.images,
    status: product.status,
    upload_status: product.uploadStatus,
    etsy_listing_id: product.etsyListingId,
    source_url: product.sourceUrl,
    created_at: product.createdAt.toISOString(),
    updated_at: product.updatedAt.toISOString(),
  };
}

export function etsyOrderView(order: EtsyShopOrder): EtsyOrder {
  return {
    id: order.id,
    user_id: order.etsyProfileId,
    store_id: order.etsyStoreId,
    product_id: null,
    etsy_order_id: order.receiptId,
    buyer_name: order.buyerName,
    buyer_email: null,
    currency: order.currency ?? "TRY",
    total: order.total,
    status: order.etsyStatus ?? "new",
    shipping_info: order.address,
    created_at: order.createdAt.toISOString(),
    updated_at: order.updatedAt.toISOString(),
  };
}
