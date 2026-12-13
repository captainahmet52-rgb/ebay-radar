"use client";

import { useState } from "react";
import { Loader2, Truck, Factory, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ProductTypeOption {
  id: string;
  category: string;
  name: string;
  costTry: number | null;
}

export interface ShopOrderRow {
  id: string;
  receiptId: string;
  storeName: string | null;
  productTitle: string;
  productImage: string | null;
  supplier: { id: string; status: string; typeName: string; shippingUsd: number; costUsd: number | null } | null;
}

interface Option {
  provider: string;
  service: string;
  priceUsd: number;
}

interface Quote {
  options: Option[];
  costUsd: number;
  hasSupplier: boolean;
}

const MAX_DESIGNS = 4;
const field =
  "w-full px-3 py-2.5 bg-[#0c0a09] border border-[#292524] rounded-lg text-[#d6d3d1] text-sm outline-none focus:border-[#f1641e]/50";
const primary =
  "inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#f1641e] hover:bg-[#d65212] text-white text-sm font-bold transition disabled:opacity-50";

async function post(url: string, body: BodyInit, json = true): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, {
    method: "POST",
    body,
    headers: json ? { "Content-Type": "application/json" } : undefined,
  }).catch(() => null);
  const data = ((await res?.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
  return { ok: Boolean(res?.ok), data };
}

/** 1. adım: ürün türü → kargo seçeneği → kargo ücretini öde (etiket gelir). */
function ShippingStep({ order, types, balanceUsd, onDone }: { order: ShopOrderRow; types: ProductTypeOption[]; balanceUsd: number; onDone: () => void }) {
  const [typeId, setTypeId] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [choice, setChoice] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pickType(id: string) {
    setTypeId(id);
    setQuote(null);
    setError("");
    if (!id) return;
    setBusy(true);
    const r = await post(`/api/etsy/shop-orders/${order.id}/quote`, JSON.stringify({ typeId: id }));
    setBusy(false);
    if (!r.ok) return setError(String(r.data.error ?? "Kargo fiyatı alınamadı"));
    setQuote(r.data as unknown as Quote);
    setChoice(0);
  }

  async function pay() {
    const opt = quote?.options[choice];
    if (!opt) return;
    setBusy(true);
    setError("");
    const r = await post(
      `/api/etsy/shop-orders/${order.id}/shipping`,
      JSON.stringify({ typeId, provider: opt.provider, service: opt.service })
    );
    setBusy(false);
    if (!r.ok) return setError(String(r.data.error ?? "Olmadı, tekrar dene"));
    onDone();
  }

  const opt = quote?.options[choice];
  const categories = [...new Set(types.map((t) => t.category))];

  return (
    <div className="flex flex-col gap-4">
      <label className="text-sm text-stone-300">
        Bu sipariş hangi ürün?
        <select value={typeId} onChange={(e) => void pickType(e.target.value)} className={cn(field, "mt-1.5")}>
          <option value="">Ürün türü seç…</option>
          {categories.map((c) => (
            <optgroup key={c} label={c}>
              {types.filter((t) => t.category === c).map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {types.length === 0 && <p className="text-xs text-amber-400">Henüz ürün türü tanımlı değil — yönetici ekleyince seçebilirsin.</p>}
      {busy && !quote && <Loader2 className="w-4 h-4 animate-spin text-stone-400" />}
      {quote && (
        <>
          <div className="text-sm text-stone-300">
            Kargo seçeneği
            <div className="mt-1.5 grid gap-2">
              {quote.options.map((o, i) => (
                <button
                  key={`${o.provider}-${o.service}`}
                  type="button"
                  onClick={() => setChoice(i)}
                  className={cn(
                    "flex justify-between gap-3 px-3 py-2.5 rounded-lg border text-sm text-left",
                    i === choice ? "border-[#f1641e] bg-[#f1641e]/10" : "border-[#292524] hover:border-[#44403c]"
                  )}
                >
                  <span>{o.provider.toUpperCase()} · {o.service.replace(/_/g, " ")}</span>
                  <span className="font-bold">${o.priceUsd.toFixed(2)}</span>
                </button>
              ))}
            </div>
          </div>
          <p className="text-xs text-stone-500">
            Sonraki adımda tedarikçi ücreti: <b className="text-stone-300">${quote.costUsd.toFixed(2)}</b>
            {!quote.hasSupplier && <span className="text-amber-400"> — bu kategoride henüz tedarikçi yok</span>}
          </p>
          <p className="text-xs text-stone-500">Bakiyen: ${balanceUsd.toFixed(2)}</p>
          <button type="button" disabled={busy || !opt} onClick={() => void pay()} className={cn(primary, "self-start")}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Truck className="w-4 h-4" />}
            Kargo ücretini öde ({opt ? `$${opt.priceUsd.toFixed(2)}` : "—"})
          </button>
        </>
      )}
      {error && <p className="text-sm text-red-400">{error}</p>}
    </div>
  );
}

/** 2. adım: tedarikçi ücretini öde → sipariş tedarikçiye gider. */
function ForwardStep({ order, balanceUsd, onDone }: { order: ShopOrderRow; balanceUsd: number; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const supplierId = order.supplier?.id ?? "";

  async function send() {
    setBusy(true);
    setError("");
    const body = new FormData();
    if (note.trim()) body.set("note", note.trim());
    for (const f of files) body.append("designs", f);
    const r = await post(`/api/etsy/supplier-orders/${supplierId}/forward`, body, false);
    setBusy(false);
    if (!r.ok) return setError(String(r.data.error ?? "Olmadı, tekrar dene"));
    onDone();
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-stone-300">
        Kargo etiketi hazır. Şimdi tedarikçi ücretini öde; sipariş etiket ve ürün görseliyle tedarikçiye gider.
      </p>
      <label className="text-sm text-stone-300">
        Tedarikçiye not <span className="text-stone-500">(isteğe bağlı — renk, isim, kişiselleştirme…)</span>
        <textarea value={note} maxLength={1000} rows={3} onChange={(e) => setNote(e.target.value)} className={cn(field, "mt-1.5 resize-none")} />
      </label>
      <label className="text-sm text-stone-300">
        Ek görseller <span className="text-stone-500">(isteğe bağlı, en fazla {MAX_DESIGNS})</span>
        <input
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, MAX_DESIGNS))}
          className="mt-1.5 block text-xs text-stone-400"
        />
      </label>
      <p className="text-xs text-stone-500">Bakiyen: ${balanceUsd.toFixed(2)}</p>
      <button type="button" disabled={busy} onClick={() => void send()} className={cn(primary, "self-start")}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Factory className="w-4 h-4" />}
        Tedarikçi ücretini öde ve gönder
      </button>
      {error && <p className="text-sm text-red-400">{error}</p>}
    </div>
  );
}

export function SupplierFlowModal(props: {
  order: ShopOrderRow;
  types: ProductTypeOption[];
  balanceUsd: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const { order } = props;
  const step = order.supplier?.status === "label_ready" ? "forward" : "shipping";
  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[100] flex items-center justify-center p-4" onClick={props.onClose}>
      <div className="bg-[#1c1917] border border-[#292524] rounded-2xl w-full max-w-lg p-4 sm:p-6 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-start gap-3 mb-4">
          <div className="min-w-0">
            <p className="text-xs text-stone-500">{step === "shipping" ? "Adım 1/2 — Kargo" : "Adım 2/2 — Tedarikçi"}</p>
            <h3 className="font-bold text-[#fafaf9] line-clamp-2">{order.productTitle}</h3>
          </div>
          <button onClick={props.onClose} className="text-stone-500 hover:text-white p-2 -m-2 flex-shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>
        {step === "shipping" ? (
          <ShippingStep order={order} types={props.types} balanceUsd={props.balanceUsd} onDone={props.onDone} />
        ) : (
          <ForwardStep order={order} balanceUsd={props.balanceUsd} onDone={props.onDone} />
        )}
      </div>
    </div>
  );
}
