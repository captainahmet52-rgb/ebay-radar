"use client";

import { Fragment, useState } from "react";
import { motion } from "framer-motion";
import useSWR from "swr";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import { fetcher } from "@/lib/fetcher";
import type { FulfillmentStatus } from "@/types";
import { WalletPanel } from "@/components/wallet/wallet-panel";
import { OrderBotToggle } from "./order-bot-toggle";
import { OrderDetails, amazonText, ebaySymbol, money, profitClass, profitText, type OrderMoney } from "./order-details";

function marketLabel(m?: string): string {
  if (!m) return "—";
  const map: Record<string, string> = {
    EBAY_US: "🇺🇸 US", EBAY_GB: "🇬🇧 UK", EBAY_DE: "🇩🇪 DE",
  };
  return map[m] ?? m.replace("EBAY_", "");
}

interface StoreMeta {
  id: string;
  ebayUserId: string;
  marketplace: string;
}

interface Order extends OrderMoney {
  ebayOrderId?: string;
  fulfillmentStatus: FulfillmentStatus;
  trackingNumber?: string | null;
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
      amazonMarket?: string | null;
    };
    ebayAccount?: {
      id: string;
      ebayUserId: string;
      marketplace: string;
    };
  };
}

function SkeletonRow() {
  return (
    <tr>
      {Array.from({ length: 9 }).map((_, i) => (
        <td key={i} className="px-4 py-3">
          <div className="shimmer h-4 rounded w-full" />
        </td>
      ))}
    </tr>
  );
}

export default function OrdersPage() {
  const [storeFilter, setStoreFilter] = useState("");
  const ordersUrl = storeFilter ? `/api/orders?ebayAccountId=${storeFilter}` : "/api/orders";
  const { data: ordersRes, isLoading, mutate } = useSWR(ordersUrl, fetcher);
  const { data: stats } = useSWR("/api/orders/stats", fetcher);
  const { data: accountsRes } = useSWR("/api/ebay/accounts", fetcher);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const stores: StoreMeta[] = accountsRes?.data ?? [];
  const safeOrders: Order[] = ordersRes?.data ?? [];
  const totalProfit = safeOrders.reduce((sum, o) => sum + (o.netProfit ?? 0), 0);

  async function post(id: string, path: string, okMsg?: string) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/orders/${id}/${path}`, { method: "POST" });
      const j = await res.json();
      if (res.ok) {
        if (okMsg) alert(okMsg + (j.trackingNumber ? `\nTakip: ${j.trackingNumber}` : ""));
        mutate();
      } else if (j.needTopUp) {
        alert(`Yetersiz bakiye${j.amount ? ` ($${j.amount.toFixed(2)} gerekli)` : ""} — Aşağıdaki Cüzdan bölümünden bakiye yükle.`);
      } else {
        alert(j.error ?? "İşlem başarısız.");
      }
    } catch {
      alert("Bir hata oluştu.");
    } finally {
      setBusyId(null);
    }
  }
  const payOrder = (id: string) => post(id, "pay-order", "Ödeme alındı — takip numarası gelince eBay'e kendiliğinden yüklenir.");
  const pushTracking = (id: string) => post(id, "push-tracking", "Takip kodu eBay'e gönderildi ✓");

  // Takip çevirme kapalı: takip numarası elle girilir (Amazon kargo no ya da Aquiline no)
  async function enterTracking(id: string) {
    const trackingNumber = window.prompt("Takip numarası:")?.trim();
    if (!trackingNumber) return;
    const carrier = window
      .prompt("Kargo firması (USPS, UPS, FedEx, DHL, Amazon, Aquiline, Royal Mail, Australia Post…):", "USPS")
      ?.trim();
    if (!carrier) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/orders/${id}/tracking`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackingNumber, carrier, push: true }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok) {
        alert("Takip eBay'e yüklendi ✓");
        mutate();
      } else {
        alert(j.error ?? "Takip yüklenemedi.");
      }
    } catch {
      alert("Bir hata oluştu.");
    } finally {
      setBusyId(null);
    }
  }

  const detailsButton = (order: Order) => (
    <button
      type="button"
      aria-expanded={openId === order.id}
      onClick={() => setOpenId(openId === order.id ? null : order.id)}
      className="min-h-10 md:min-h-0 text-xs font-medium text-violet-400 hover:underline"
    >
      Ayrıntı {openId === order.id ? "▴" : "▾"}
    </button>
  );

  const renderTracking = (order: Order) => (
    <>
                      {order.trackingNumber && order.managedStatus === "awaiting_ebay_push" ? (
                        <div className="space-y-1.5">
                          <div>
                            <p className="font-mono text-[11px] text-emerald-400">{order.trackingNumber}</p>
                            <p className="text-[10px] text-slate-500 uppercase">{order.carrierCode}</p>
                          </div>
                          <button
                            onClick={() => pushTracking(order.id)}
                            disabled={busyId === order.id}
                            className="text-xs font-medium px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 whitespace-nowrap"
                          >
                            {busyId === order.id ? "…" : "eBay'e Gönder ↗"}
                          </button>
                        </div>
                      ) : order.trackingNumber ? (
                        <div>
                          <p className="font-mono text-[11px] text-emerald-400">{order.trackingNumber}</p>
                          <p className="text-[10px] text-slate-500 uppercase">{order.carrierCode}</p>
                          {order.deliveryPhoto && (
                            <a
                              href={`/api/delivery-photo/${order.deliveryPhoto.token}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[10px] text-sky-400 hover:underline"
                              title="Kargocunun kapıda çektiği fotoğraf. Alıcı 'paket gelmedi' derse eBay mesajıyla kendiliğinden gönderilir."
                            >
                              📸 Teslim fotoğrafı{order.deliveryPhoto.sentAt ? " · alıcıya gönderildi" : ""}
                            </a>
                          )}
                        </div>
                      ) : order.managedStatus === "awaiting_admin" ? (
                        <span className="text-[11px] text-slate-500">Hazırlanıyor…</span>
                      ) : order.managedStatus === "bot_placing" || order.managedStatus === "bot_check" ? (
                        <span className="text-[11px] text-violet-300">Bot sipariş veriyor…</span>
                      ) : order.managedStatus === "awaiting_tracking_payment" && order.autoOrderStatus === "placed" ? (
                        <span className="text-[11px] text-slate-400">Amazon&apos;da verildi — takip bekleniyor</span>
                      ) : order.managedStatus === "awaiting_order_payment" ? (
                        <button
                          onClick={() => payOrder(order.id)}
                          disabled={busyId === order.id}
                          title={`Amazon maliyeti ${(order.sourceCostUsd ?? 0).toFixed(2)} + hizmet bedeli ${(order.markupUsd ?? 0).toFixed(2)} — takip numarası kendiliğinden eBay'e yüklenir`}
                          className="text-xs font-medium px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50 whitespace-nowrap"
                        >
                          {busyId === order.id ? "…" : `Sipariş Öde ${((order.sourceCostUsd ?? 0) + (order.markupUsd ?? 0)).toFixed(2)}`}
                        </button>
                      ) : (
                        <button
                          onClick={() => enterTracking(order.id)}
                          disabled={busyId === order.id}
                          className="text-xs font-medium px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50 whitespace-nowrap"
                          title="Amazon kargo numarasını ya da Aquiline numarasını gir — eBay'e yüklenir (ücretsiz)"
                        >
                          {busyId === order.id ? "…" : "Takip Gir"}
                        </button>
                      )}
    </>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="space-y-6 max-w-7xl mx-auto"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Siparişler</h1>
          <p className="text-sm text-slate-400 mt-1">Tüm eBay siparişleri</p>
        </div>
        <a
          href={`/api/orders/export${storeFilter ? `?ebayAccountId=${storeFilter}` : ""}`}
          className="text-sm text-violet-400 hover:underline sm:ml-auto"
        >
          CSV indir
        </a>
        {stores.length > 1 && (
          <select
            value={storeFilter}
            onChange={(e) => setStoreFilter(e.target.value)}
            className="w-full sm:w-auto min-h-10 sm:min-h-0 bg-slate-800 border border-slate-700/50 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-violet-500/50"
          >
            <option value="">Tüm mağazalar</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id} className="bg-slate-800">
                {s.ebayUserId} — {marketLabel(s.marketplace)}
              </option>
            ))}
          </select>
        )}
      </div>

      <OrderBotToggle />
      <WalletPanel />

      {/* Summary */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-slate-900/50 border border-slate-700/50 rounded-2xl p-4 sm:p-5"
        >
          <p className="text-sm text-slate-400">Toplam Sipariş</p>
          <p className="text-2xl font-bold text-white mt-1">{stats?.totalOrders ?? safeOrders.length}</p>
        </motion.div>
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
          className="bg-slate-900/50 border border-slate-700/50 rounded-2xl p-4 sm:p-5"
        >
          <p className="text-sm text-slate-400">Toplam Kâr</p>
          <p className={`text-2xl font-bold mt-1 ${profitClass(stats?.totalProfit ?? totalProfit)}`}>
            {money(stats?.totalProfit ?? totalProfit, "$")}
          </p>
        </motion.div>
      </div>

      {/* Table */}
      <div className="bg-slate-900/50 backdrop-blur-xl border border-slate-700/50 rounded-2xl overflow-hidden">
        {/* Mobil: kart listesi */}
        <div className="md:hidden divide-y divide-slate-700/30">
          {isLoading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="p-4 space-y-2">
                <div className="shimmer h-4 rounded w-1/3" />
                <div className="shimmer h-4 rounded w-full" />
                <div className="shimmer h-4 rounded w-2/3" />
              </div>
            ))
          ) : safeOrders.length === 0 ? (
            <p className="px-4 py-12 text-center text-sm text-slate-400">Henüz sipariş yok.</p>
          ) : (
            safeOrders.map((order) => (
              <div key={order.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-xs text-slate-300 break-all">
                      {order.ebayOrderId ?? `#${order.id.slice(0, 8)}`}
                    </p>
                    <p className="font-mono text-xs text-violet-400 mt-1 break-all">
                      {order.listing?.product?.asin ?? "—"}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5 line-clamp-2 break-words">
                      {order.listing?.product?.title}
                    </p>
                  </div>
                  <Badge variant={order.fulfillmentStatus} />
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">Satış</p>
                    <p className="font-mono font-semibold text-white">{money(order.soldPrice ?? 0, ebaySymbol(order))}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">Amazon</p>
                    <p className="font-mono text-slate-300">
                      {amazonText(order)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">Net kâr</p>
                    <p className={`font-semibold ${profitClass(order.netProfit)}`}>
                      {profitText(order)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 text-[11px] text-slate-500">
                  <span className="truncate min-w-0">
                    {order.listing?.ebayAccount?.ebayUserId ?? "—"} · {marketLabel(order.listing?.ebayAccount?.marketplace)}
                  </span>
                  <span className="flex-shrink-0">{formatDate(order.createdAt)}</span>
                </div>
                <div className="[&_button]:min-h-10 [&_button]:w-full">{renderTracking(order)}</div>
                {detailsButton(order)}
                {openId === order.id && <OrderDetails order={order} onSaved={() => mutate()} />}
              </div>
            ))
          )}
        </div>

        {/* Masaüstü: tablo */}
        <div className="hidden md:block overflow-x-auto [container-type:inline-size]">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-700/50 bg-slate-900/60">
                {["eBay Sipariş ID", "Ürün", "Mağaza", "Satış $", "Amazon $", "Net Kâr", "Durum", "Kargo", "Tarih"].map(
                  (col) => (
                    <th
                      key={col}
                      className="px-4 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap"
                    >
                      {col}
                    </th>
                  )
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/30">
              {isLoading
                ? Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} />)
                : safeOrders.length === 0
                ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-16 text-center text-slate-400">
                      Henüz sipariş yok.
                    </td>
                  </tr>
                )
                : safeOrders.map((order, index) => (
                  <Fragment key={order.id}>
                  <motion.tr
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.04 }}
                    className="hover:bg-white/[0.02] transition-colors"
                  >
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs text-slate-300">
                        {order.ebayOrderId ?? `#${order.id.slice(0, 8)}`}
                      </span>
                      <div className="mt-1">{detailsButton(order)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs text-violet-400">
                        {order.listing?.product?.asin ?? "—"}
                      </p>
                      <p className="text-[10px] text-slate-500 mt-0.5 max-w-[160px] truncate">
                        {order.listing?.product?.title}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-xs text-slate-300">{order.listing?.ebayAccount?.ebayUserId ?? "—"}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">{marketLabel(order.listing?.ebayAccount?.marketplace)}</p>
                    </td>
                    <td className="px-4 py-3 text-white font-semibold font-mono text-xs">
                      {money(order.soldPrice ?? 0, ebaySymbol(order))}
                    </td>
                    <td className="px-4 py-3 text-slate-300 font-mono text-xs">
                      {amazonText(order)}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-semibold ${profitClass(order.netProfit)}`}>
                        {profitText(order)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={order.fulfillmentStatus} />
                    </td>
                    <td className="px-4 py-3">
                      {renderTracking(order)}
                    </td>
                    <td className="px-4 py-3 text-slate-500 text-xs">
                      {formatDate(order.createdAt)}
                    </td>
                  </motion.tr>
                  {openId === order.id && (
                    <tr>
                      <td colSpan={9} className="p-0">
                        <div className="sticky left-0 w-[100cqw] px-4 py-4">
                          <OrderDetails order={order} onSaved={() => mutate()} />
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </motion.div>
  );
}
