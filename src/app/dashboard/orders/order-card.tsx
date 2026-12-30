"use client";

import { ChevronDown, Package } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import { storeName } from "@/lib/store-name";
import type { FulfillmentStatus } from "@/types";
import { OrderDetails, amazonText, ebaySymbol, money, profitClass, profitText, type OrderMoney } from "./order-details";

export interface Order extends OrderMoney {
  ebayOrderId?: string;
  fulfillmentStatus: FulfillmentStatus;
  trackingNumber?: string | null;
  amazonTrackingNo?: string | null;
  carrierCode?: string | null;
  managedStatus?: string | null;
  deliveryPhoto?: { token: string; sentAt: string | null } | null;
  markupUsd?: number | null;
  verifiedAt?: string;
  createdAt: string;
  listing?: {
    product?: {
      asin: string;
      title: string;
      imageUrl?: string | null;
      amazonMarket?: string | null;
    };
    ebayAccount?: {
      id: string;
      ebayUserId: string;
      ebayUsername?: string | null;
      marketplace: string;
    };
  };
}

export function marketLabel(m?: string): string {
  if (!m) return "—";
  const map: Record<string, string> = {
    EBAY_US: "🇺🇸 US", EBAY_GB: "🇬🇧 UK", EBAY_DE: "🇩🇪 DE",
  };
  return map[m] ?? m.replace("EBAY_", "");
}

export function isWaiting(o: Order): boolean {
  return o.fulfillmentStatus !== "fulfilled" && o.fulfillmentStatus !== "cancelled";
}

function Steps({ order }: { order: Order }) {
  const done = order.fulfillmentStatus === "fulfilled";
  const steps: [string, boolean][] = [
    ["Sipariş geldi", true],
    ["Amazon'da verildi", done || !!order.amazonOrderId || order.autoOrderStatus === "placed" || !!order.trackingNumber],
    ["Takip numarası", done || !!order.trackingNumber],
    ["Tamamlandı", done],
  ];
  return (
    <ol className="ln-g-adim">
      {steps.map(([label, ok]) => (
        <li key={label} className={ok ? "ln-tamam" : undefined}>
          {label}
          <span className="sr-only">{ok ? " (tamam)" : " (bekliyor)"}</span>
        </li>
      ))}
    </ol>
  );
}

export function OrderCard({ order, open, onToggle, onSaved, tracking }: {
  order: Order;
  open: boolean;
  onToggle: () => void;
  onSaved: () => unknown;
  tracking: React.ReactNode;
}) {
  return (
    <li className={`ln-g-siparis${isWaiting(order) ? " ln-bekler" : ""}`}>
      <div className="ln-sp-ust">
        <div className="ln-s-foto">
          {order.listing?.product?.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={order.listing.product.imageUrl} alt="" loading="lazy" />
          ) : (
            <Package className="h-8 w-8" aria-hidden="true" />
          )}
        </div>
        <div className="ln-s-ad">
          <p className="ln-s-baslik">{order.listing?.product?.title ?? order.listing?.product?.asin ?? "—"}</p>
          <p className="ln-s-alt">
            <span className="font-mono">{order.ebayOrderId ?? `#${order.id.slice(0, 8)}`}</span> ·{" "}
            <span className="font-mono">{order.listing?.product?.asin ?? "—"}</span>
          </p>
          <p className="ln-s-alt">
            {order.listing?.ebayAccount ? storeName(order.listing.ebayAccount) : "—"} · {marketLabel(order.listing?.ebayAccount?.marketplace)} · {formatDate(order.createdAt)}
          </p>
          <div className="ln-s-rozet" key={order.fulfillmentStatus}>
            <Badge variant={order.fulfillmentStatus} />
          </div>
        </div>
        <dl className="ln-sp-para">
          <div className="ln-sp-kar">
            <dt>Net kâr</dt>
            <dd className={profitClass(order.netProfit)}>{profitText(order)}</dd>
          </div>
          <div>
            <dt>Satış</dt>
            <dd>{money(order.soldPrice ?? 0, ebaySymbol(order))}</dd>
          </div>
          <div>
            <dt>Amazon</dt>
            <dd>{amazonText(order)}</dd>
          </div>
        </dl>
      </div>
      <div className="ln-sp-alt">
        {order.fulfillmentStatus !== "cancelled" && <Steps order={order} />}
        <div className="ln-sp-takip">{tracking}</div>
        <button type="button" aria-expanded={open} onClick={onToggle} className="ln-ayrinti">
          Ayrıntı <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div className="ln-sp-detay">
          <OrderDetails order={order} onSaved={onSaved} />
        </div>
      )}
    </li>
  );
}
