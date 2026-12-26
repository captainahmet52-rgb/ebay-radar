"use client";

import { useId, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { fetcher } from "@/lib/fetcher";
import { marketCurrency, orderCost } from "@/lib/orders/order-cost";
import { formatDate } from "@/lib/utils";

export interface OrderMoney {
  id: string;
  soldPrice: number;
  netProfit?: number | null;
  sellerNote?: string | null;
  amazonPaidTotal?: number | null;
  amazonPriceAtSale?: number | null;
  sourceCostUsd?: number | null;
  markupUsd?: number | null;
  placedBy?: string | null;
  autoOrderStatus?: string | null;
  orderChargePaidAt?: string | null;
  amazonBuyer?: { id: string; name: string } | null;
  amazonBuyerId?: string | null;
  amazonOrderId?: string | null;
  ebayFeeActual?: number | null;
  soldViaAd?: boolean | null;
  adRatePct?: number | null;
  buyerMessages?: { kind: string; status: string; sentAt: string | null }[];
  listing?: { product?: { amazonMarket?: string | null }; ebayAccount?: { marketplace: string } };
}

const SYMBOL: Record<string, string> = { USD: "$", GBP: "£", EUR: "€", AUD: "A$", CAD: "C$", TRY: "₺" };

export function ebaySymbol(o: OrderMoney): string {
  return SYMBOL[marketCurrency(null, o.listing?.ebayAccount?.marketplace)] ?? "$";
}

export function money(n: number, symbol: string): string {
  return `${n < 0 ? "-" : ""}${symbol}${Math.abs(n).toFixed(2)}`;
}

export function profitText(o: OrderMoney): string {
  if (o.netProfit == null) return "—";
  return `${o.netProfit >= 0 ? "+" : ""}${money(o.netProfit, ebaySymbol(o))}`;
}

export function profitClass(n?: number | null): string {
  return n != null && n < 0 ? "text-red-400" : "text-emerald-400";
}

function amazonCurrency(o: OrderMoney): string {
  return marketCurrency(o.listing?.product?.amazonMarket, o.listing?.ebayAccount?.marketplace);
}

export function amazonCost(o: OrderMoney): { value: number; real: boolean; symbol: string } | null {
  const c = orderCost(o, amazonCurrency(o));
  return c && { value: c.value, real: c.real, symbol: SYMBOL[c.currency] ?? "$" };
}

export function amazonText(o: OrderMoney): string {
  const c = amazonCost(o);
  return c ? `${c.real ? "" : "≈"}${money(c.value, c.symbol)}` : "—";
}

const KIND_TR: Record<string, string> = { thanks: "Teşekkür", shipped: "Kargo", delivered: "Teslim" };
const STATUS_TR: Record<string, string> = { sent: "gönderildi", sending: "belli değil", failed: "gönderilemedi" };

const inputClass =
  "w-full min-h-10 rounded-lg bg-slate-800 border border-slate-700/50 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-violet-500/50";

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "Kaydedilemedi");
  return j;
}

export function OrderDetails({ order, onSaved }: { order: OrderMoney; onSaved: () => unknown }) {
  const id = useId();
  const savedPaid = order.amazonPaidTotal != null ? String(order.amazonPaidTotal) : "";
  const savedBuyer = order.amazonBuyerId ?? order.amazonBuyer?.id ?? "";
  const [note, setNote] = useState(order.sellerNote ?? "");
  const [paid, setPaid] = useState(savedPaid);
  const [buyerId, setBuyerId] = useState(savedBuyer);
  const [amazonOrderId, setAmazonOrderId] = useState("");
  const [newBuyer, setNewBuyer] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const { data: buyersRes, mutate: reloadBuyers } = useSWR<{ data: { id: string; name: string }[] }>("/api/amazon-buyers", fetcher);
  const buyers = buyersRes?.data ?? (order.amazonBuyer ? [order.amazonBuyer] : []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMsg(null);
    try {
      await action();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Kaydedilemedi" });
    } finally {
      setBusy(false);
    }
  }

  const addBuyer = () =>
    run(async () => {
      const name = newBuyer?.trim();
      if (!name) return;
      const j = await send("/api/amazon-buyers", "POST", { name });
      await reloadBuyers();
      setBuyerId(j.data.id);
      setNewBuyer(null);
    });

  const save = () =>
    run(async () => {
      const patch: Record<string, unknown> = {};
      if (note !== (order.sellerNote ?? "")) patch.sellerNote = note;
      if (paid.trim() !== savedPaid) {
        const n = paid.trim() ? Number(paid.trim().replace(",", ".")) : null;
        if (n !== null && !(Number.isFinite(n) && n > 0)) throw new Error("Tutarı 0'dan büyük bir sayı olarak yaz (örnek: 12,50).");
        patch.amazonPaidTotal = n;
      }
      if (buyerId !== savedBuyer) patch.amazonBuyerId = buyerId || null;
      if (!order.amazonOrderId && amazonOrderId.trim()) patch.amazonOrderId = amazonOrderId.trim();
      if (Object.keys(patch).length === 0) return setMsg({ ok: true, text: "Değişiklik yok" });
      await send(`/api/orders/${order.id}`, "PATCH", patch);
      await onSaved();
      setMsg({ ok: true, text: "Kaydedildi" });
    });

  const sale = order.soldPrice ?? 0;
  const symbol = ebaySymbol(order);
  const cost = amazonCost(order);
  const ad = order.soldViaAd ? (order.adRatePct != null ? (sale * order.adRatePct) / 100 : null) : 0;
  // eBay kesintisi henüz bilinmiyorsa net kârdan geri hesaplanır (yalnız aynı para biriminde)
  const estFee =
    order.netProfit != null && cost && cost.symbol === symbol ? sale - cost.value - (ad ?? 0) - order.netProfit : null;
  const fee = order.ebayFeeActual ?? (estFee != null && estFee >= 0 ? estFee : null);
  const realProfit = order.ebayFeeActual != null && !!cost?.real && !order.soldViaAd;

  const rows: [string, string, boolean | null][] = [
    ["Satış", money(sale, symbol), true],
    ["Amazon", amazonText(order), cost ? cost.real : null],
    [
      "eBay kesintisi",
      fee == null ? "—" : `${order.ebayFeeActual != null ? "" : "≈"}${money(fee, symbol)}`,
      fee == null ? null : order.ebayFeeActual != null,
    ],
    ["Reklam ücreti", ad == null ? "—" : `≈${money(ad, symbol)}`, ad == null ? null : false],
    ["Net kâr", profitText(order), order.netProfit == null ? null : realProfit],
  ];

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 text-left">
      <div className="min-w-0 space-y-3">
        <label className="block text-xs text-slate-400">
          Not (yalnız sen görürsün)
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} className={inputClass} />
        </label>
        <label className="block text-xs text-slate-400">
          Amazon&apos;a ödediğin tutar ({SYMBOL[amazonCurrency(order)] ?? "$"})
          <input value={paid} onChange={(e) => setPaid(e.target.value)} inputMode="decimal" className={inputClass} />
        </label>
        <label className="block text-xs text-slate-400">
          Amazon hesabı
          <select value={buyerId} onChange={(e) => setBuyerId(e.target.value)} className={inputClass}>
            <option value="">Seçilmedi</option>
            {buyers.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </label>
        {newBuyer === null ? (
          <button type="button" onClick={() => setNewBuyer("")} className="min-h-10 text-xs text-violet-400 hover:underline">
            Yeni hesap ekle
          </button>
        ) : (
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="Yeni hesap adı"
              placeholder="Hesap adı"
              value={newBuyer}
              onChange={(e) => setNewBuyer(e.target.value)}
              maxLength={60}
              className={`${inputClass} flex-1 min-w-0`}
            />
            <Button size="sm" onClick={addBuyer} disabled={busy || !newBuyer.trim()}>Ekle</Button>
          </div>
        )}
        <label htmlFor={id} className="block text-xs text-slate-400">Amazon sipariş numarası</label>
        <input
          id={id}
          value={order.amazonOrderId ?? amazonOrderId}
          readOnly={!!order.amazonOrderId}
          onChange={(e) => setAmazonOrderId(e.target.value)}
          className={`${inputClass} font-mono`}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" className="min-h-10" onClick={save} loading={busy}>Kaydet</Button>
          {msg && (
            <span role="status" className={msg.ok ? "text-xs text-emerald-400" : "text-xs text-red-400"}>{msg.text}</span>
          )}
        </div>
      </div>
      <div className="min-w-0 space-y-3">
        <dl className="space-y-1.5 text-sm">
          {rows.map(([label, value, real]) => (
            <div key={label} className="flex flex-wrap items-baseline justify-between gap-2">
              <dt className="text-slate-400">
                {label}
                {real !== null && <span className="ml-1 text-[10px] text-slate-500">{real ? "gerçek" : "tahmini"}</span>}
              </dt>
              <dd className={`font-mono ${label === "Net kâr" ? profitClass(order.netProfit) : "text-white"}`}>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="text-xs text-slate-400 space-y-1">
          <p className="font-medium text-slate-300">Alıcıya giden otomatik mesajlar</p>
          {order.buyerMessages?.length ? (
            order.buyerMessages.map((m) => (
              <p key={m.kind}>
                {KIND_TR[m.kind] ?? m.kind}: {STATUS_TR[m.status] ?? m.status}
                {m.sentAt && ` · ${formatDate(m.sentAt)}`}
              </p>
            ))
          ) : (
            <p>Henüz mesaj yok.</p>
          )}
        </div>
      </div>
    </div>
  );
}
