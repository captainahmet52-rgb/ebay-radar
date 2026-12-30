"use client";

import { useState } from "react";
import useSWR from "swr";
import { Download, PackageCheck } from "lucide-react";
import { fetcher } from "@/lib/fetcher";
import { storeName } from "@/lib/store-name";
import { WalletPanel } from "@/components/wallet/wallet-panel";
import { OrderBotToggle } from "./order-bot-toggle";
import { isAmazonTbaNumber } from "@/lib/carriers";
import { money, profitClass } from "./order-details";
import { OrderCard, isWaiting, marketLabel, type Order } from "./order-card";

interface StoreMeta {
  id: string;
  ebayUserId: string;
  ebayUsername?: string | null;
  marketplace: string;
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

  const renderTracking = (order: Order) => (
    <>
                      {order.trackingNumber && order.managedStatus === "awaiting_ebay_push" ? (
                        <div className="space-y-1.5">
                          <div>
                            <p className="font-mono text-xs text-emerald-400">{order.trackingNumber}</p>
                            <p className="text-xs text-slate-400 uppercase">{order.carrierCode}</p>
                          </div>
                          <button
                            onClick={() => pushTracking(order.id)}
                            disabled={busyId === order.id}
                            className="ln-hap ln-hap-ana"
                          >
                            {busyId === order.id ? "…" : "eBay'e Gönder ↗"}
                          </button>
                        </div>
                      ) : order.trackingNumber ? (
                        <div>
                          <p className="font-mono text-xs text-emerald-400">{order.trackingNumber}</p>
                          <p className="text-xs text-slate-400 uppercase">{order.carrierCode}</p>
                          {order.deliveryPhoto && (
                            <a
                              href={`/api/delivery-photo/${order.deliveryPhoto.token}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs text-sky-400 hover:underline"
                              title="Kargocunun kapıda çektiği fotoğraf. Alıcı 'paket gelmedi' derse eBay mesajıyla kendiliğinden gönderilir."
                            >
                              📸 Teslim fotoğrafı{order.deliveryPhoto.sentAt ? " · alıcıya gönderildi" : ""}
                            </a>
                          )}
                        </div>
                      ) : order.managedStatus === "awaiting_admin" ? (
                        <span className="text-xs text-slate-400">Hazırlanıyor…</span>
                      ) : order.managedStatus === "bot_placing" || order.managedStatus === "bot_check" ? (
                        <span className="text-xs text-violet-300">Bot sipariş veriyor…</span>
                      ) : order.managedStatus === "awaiting_tracking_payment" && order.autoOrderStatus === "placed" ? (
                        <span className="text-xs text-slate-400">Amazon&apos;da verildi — takip bekleniyor</span>
                      ) : order.managedStatus === "awaiting_order_payment" ? (
                        <button
                          onClick={() => payOrder(order.id)}
                          disabled={busyId === order.id}
                          title={`Amazon maliyeti ${(order.sourceCostUsd ?? 0).toFixed(2)} + hizmet bedeli ${(order.markupUsd ?? 0).toFixed(2)} — takip numarası kendiliğinden eBay'e yüklenir`}
                          className="ln-hap ln-hap-ana"
                        >
                          {busyId === order.id ? "…" : `Sipariş Öde ${((order.sourceCostUsd ?? 0) + (order.markupUsd ?? 0)).toFixed(2)}`}
                        </button>
                      ) : (
                        <div className="space-y-1">
                        {isAmazonTbaNumber(order.amazonTrackingNo ?? "") && (
                          <p className="text-xs text-amber-400">Amazon kodu geldi ({order.amazonTrackingNo}). Aquiline numarasını gir.</p>
                        )}
                        <button
                          onClick={() => enterTracking(order.id)}
                          disabled={busyId === order.id}
                          className="ln-hap ln-hap-ana"
                          title="Amazon kargo numarasını ya da Aquiline numarasını gir — eBay'e yüklenir (ücretsiz)"
                        >
                          {busyId === order.id ? "…" : "Takip Gir"}
                        </button>
                        </div>
                      )}
    </>
  );

  const waiting = safeOrders.filter(isWaiting);
  const groups = [
    { title: "Bekleyen siparişler", orders: waiting },
    { title: "Tamamlanan ve iptal edilen", orders: safeOrders.filter((o) => !isWaiting(o)) },
  ].filter((g) => g.orders.length > 0);

  return (
    <div className="ln-siparisler space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div>
          <h1 className="ln-baslik">Siparişler</h1>
          <p className="ln-not">Tüm eBay siparişleri</p>
        </div>
        <a href={`/api/orders/export${storeFilter ? `?ebayAccountId=${storeFilter}` : ""}`} className="ln-hap sm:ml-auto">
          <Download className="h-4 w-4" /> CSV indir
        </a>
        {stores.length > 1 && (
          <select
            aria-label="Mağaza seç"
            value={storeFilter}
            onChange={(e) => setStoreFilter(e.target.value)}
            className="ln-hap w-full sm:w-auto"
          >
            <option value="">Tüm mağazalar</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {storeName(s)} — {marketLabel(s.marketplace)}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Summary */}
      <dl className="ln-g-sayilar ln-g-sayilar-3">
        <div className="ln-g-sayi ln-g-sayi-bekleyen">
          <dt>Bekleyen</dt>
          <dd>{stats?.pendingOrders ?? waiting.length}</dd>
        </div>
        <div className="ln-g-sayi ln-g-sayi-toplam">
          <dt>Toplam Sipariş</dt>
          <dd>{stats?.totalOrders ?? safeOrders.length}</dd>
        </div>
        <div className="ln-g-sayi ln-g-sayi-kar">
          <dt>Toplam Kâr</dt>
          <dd className={(stats?.totalProfit ?? totalProfit) < 0 ? profitClass(-1) : undefined}>
            {money(stats?.totalProfit ?? totalProfit, "$")}
          </dd>
        </div>
      </dl>

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="shimmer h-36" />)}
        </div>
      ) : safeOrders.length === 0 ? (
        <div className="ln-bos">
          <PackageCheck className="h-10 w-10" aria-hidden="true" />
          <p>Henüz sipariş yok.</p>
        </div>
      ) : (
        groups.map((g) => (
          <section key={g.title} className="space-y-3">
            <h2 className="ln-bolum">{g.title} ({g.orders.length})</h2>
            <ul className="ln-satirlar">
              {g.orders.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  open={openId === order.id}
                  onToggle={() => setOpenId(openId === order.id ? null : order.id)}
                  onSaved={() => mutate()}
                  tracking={renderTracking(order)}
                />
              ))}
            </ul>
          </section>
        ))
      )}

      <OrderBotToggle />
      <WalletPanel />
    </div>
  );
}
