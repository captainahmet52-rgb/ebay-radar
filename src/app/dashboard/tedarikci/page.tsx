"use client";

import { useCallback, useEffect, useState } from "react";
import { FileDown, Loader2, Hammer, Truck } from "lucide-react";
import { cn } from "@/lib/utils";

interface SupplierOrder {
  id: string;
  productTitle: string;
  productImage: string | null;
  category: string;
  typeName: string;
  note: string | null;
  status: "sent" | "in_production" | "shipped";
  trackingNumber: string | null;
  carrier: string | null;
  forwardedAt: string | null;
  shippedAt: string | null;
  files: { id: string; kind: string; name: string }[];
}

const REFRESH_MS = 60_000;
const STATUS: Record<SupplierOrder["status"], { label: string; cls: string }> = {
  sent: { label: "Yeni iş", cls: "text-orange-300 bg-orange-500/10 border-orange-500/30" },
  in_production: { label: "Üretimde", cls: "text-sky-300 bg-sky-500/10 border-sky-500/30" },
  shipped: { label: "Kargolandı", cls: "text-emerald-300 bg-emerald-500/10 border-emerald-500/30" },
};

function OrderRow({ o, onMove }: { o: SupplierOrder; onMove: (id: string, action: "start" | "ship") => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const label = o.files.find((f) => f.kind === "label");
  const designs = o.files.filter((f) => f.kind === "design");
  const st = STATUS[o.status];

  async function move(action: "start" | "ship") {
    setBusy(true);
    await onMove(o.id, action);
    setBusy(false);
  }

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 flex flex-wrap sm:flex-nowrap gap-3 sm:gap-4">
      {o.productImage ? (
        <a href={o.productImage} target="_blank" rel="noreferrer" className="shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={o.productImage} alt="" className="w-16 h-16 sm:w-24 sm:h-24 rounded-lg object-cover border border-slate-700" />
        </a>
      ) : (
        <div className="w-16 h-16 sm:w-24 sm:h-24 rounded-lg bg-slate-800 shrink-0" />
      )}
      <div className="min-w-0 flex-1 basis-[calc(100%-5rem)] sm:basis-0">
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <span className={cn("text-[11px] font-bold px-2 py-0.5 rounded-full border", st.cls)}>{st.label}</span>
          <span className="text-xs text-slate-500">{o.category} · {o.typeName}</span>
        </div>
        <p className="font-semibold text-sm break-words">{o.productTitle}</p>
        {o.note && <p className="text-sm text-amber-200 mt-1 whitespace-pre-wrap">Not: {o.note}</p>}
        <div className="flex flex-wrap gap-3 mt-2 text-xs">
          {label ? (
            <a href={`/api/etsy/supplier-files/${label.id}`} className="inline-flex items-center gap-1 text-sky-300 hover:text-white font-semibold">
              <FileDown className="w-3.5 h-3.5" /> Kargo etiketi (PDF)
            </a>
          ) : (
            <span className="text-amber-400">Etiket henüz gelmedi</span>
          )}
          {designs.map((d, i) => (
            <a key={d.id} href={`/api/etsy/supplier-files/${d.id}`} className="inline-flex items-center gap-1 text-slate-300 hover:text-white">
              <FileDown className="w-3.5 h-3.5" /> Görsel {i + 1}
            </a>
          ))}
        </div>
        {o.trackingNumber && (
          <p className="text-xs text-slate-500 mt-1">Takip no: <span className="font-mono">{o.trackingNumber}</span>{o.carrier && ` (${o.carrier})`}</p>
        )}
      </div>
      <div className="flex flex-row sm:flex-col gap-2 shrink-0 w-full sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none [&>button]:justify-center [&>button]:min-h-10 sm:[&>button]:min-h-0">
        {o.status === "sent" && (
          <button disabled={busy} onClick={() => void move("start")} className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Hammer className="w-3.5 h-3.5" />} Üretime aldım
          </button>
        )}
        {o.status !== "shipped" && (
          <button disabled={busy} onClick={() => void move("ship")} className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Truck className="w-3.5 h-3.5" />} Kargoladım
          </button>
        )}
      </div>
    </div>
  );
}

export default function SupplierPanelPage() {
  const [orders, setOrders] = useState<SupplierOrder[] | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/supplier/orders", { cache: "no-store" }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { orders?: SupplierOrder[]; category?: string | null; error?: string } | null;
    if (!res?.ok || !body?.orders) return setError(body?.error ?? "Siparişler yüklenemedi");
    setError("");
    setOrders(body.orders);
    setCategory(body.category ?? null);
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  async function move(id: string, action: "start" | "ship") {
    const res = await fetch(`/api/supplier/orders/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }).catch(() => null);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error ?? "Olmadı, tekrar dene");
    }
    await load();
  }

  const open = orders?.filter((o) => o.status !== "shipped") ?? [];
  const done = orders?.filter((o) => o.status === "shipped") ?? [];

  return (
    <div className="max-w-4xl">
      <h1 className="text-xl font-bold mb-1">Tedarikçi Paneli</h1>
      <p className="text-sm text-slate-400 mb-5">
        {category ? `${category} kategorisi. ` : ""}Ürünü üret, etiketi yazdırıp pakete yapıştır ve kargoya ver; sonra &quot;Kargoladım&quot;a bas.
      </p>
      {error && <p className="text-sm text-red-400 mb-4">{error}</p>}
      {!orders && !error && <p className="text-sm text-slate-400">Yükleniyor…</p>}
      {orders && (
        <>
          <h2 className="font-semibold mb-2">Bekleyen işler ({open.length})</h2>
          {open.length === 0 ? <p className="text-sm text-slate-500 mb-6">Şu an bekleyen iş yok.</p> : (
            <div className="grid gap-3 mb-8">{open.map((o) => <OrderRow key={o.id} o={o} onMove={move} />)}</div>
          )}
          {done.length > 0 && (
            <>
              <h2 className="font-semibold mb-2 text-slate-400">Kargolananlar</h2>
              <div className="grid gap-3 opacity-70">{done.slice(0, 30).map((o) => <OrderRow key={o.id} o={o} onMove={move} />)}</div>
            </>
          )}
        </>
      )}
    </div>
  );
}
