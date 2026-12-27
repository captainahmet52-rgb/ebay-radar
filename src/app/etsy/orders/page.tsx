"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Search, RefreshCw, Copy, FileDown, Wifi, WifiOff } from "lucide-react";
import { EtsyReady, PageHeader, Empty, InfoCard } from "@/components/etsy/shared";
import { SupplierFlowModal, type ProductTypeOption, type ShopOrderRow } from "@/components/etsy/supplier-flow-modal";
import { cn } from "@/lib/utils";

interface SupplierInfo {
  id: string;
  status: string;
  typeName: string;
  shippingUsd: number;
  costUsd: number | null;
  trackingNumber: string | null;
  carrier: string | null;
  error: string | null;
  labelFileId: string | null;
}

interface Order extends ShopOrderRow {
  buyerName: string | null;
  total: number | null;
  currency: string | null;
  country: string | null;
  city: string | null;
  addressMissing: string[];
  orderedAt: string | null;
  createdAt: string;
  supplier: SupplierInfo | null;
}

interface ExtensionInfo {
  etsyStoreId: string;
  version: string | null;
  seenAt: string;
  online: boolean;
  lastError: string | null;
}

interface Data {
  shippingConfigured: boolean;
  balanceUsd: number;
  extension: ExtensionInfo[];
  types: ProductTypeOption[];
  orders: Order[];
}

const REFRESH_MS = 60_000;

const STAGES: Record<string, { label: string; cls: string }> = {
  none: { label: "Yeni", cls: "text-orange-400 bg-orange-400/10 border-orange-400/30" },
  label_pending: { label: "Etiket bekleniyor", cls: "text-amber-400 bg-amber-400/10 border-amber-400/30" },
  label_ready: { label: "Tedarikçi ödemesi bekliyor", cls: "text-sky-400 bg-sky-400/10 border-sky-400/30" },
  sent: { label: "Tedarikçide", cls: "text-emerald-400 bg-emerald-400/10 border-emerald-400/30" },
  in_production: { label: "Üretimde", cls: "text-emerald-400 bg-emerald-400/10 border-emerald-400/30" },
  shipped: { label: "Kargolandı", cls: "text-purple-400 bg-purple-400/10 border-purple-400/30" },
  cancelled: { label: "İptal", cls: "text-red-400 bg-red-400/10 border-red-400/30" },
};

const stageOf = (o: Order) => o.supplier?.status ?? "none";
const STEP_LABELS = ["Yeni", "Ödeme", "Tedarikçide", "Kargoda"];
const STEP_OF: Record<string, number> = { none: 0, label_pending: 1, label_ready: 1, sent: 2, in_production: 2, shipped: 3 };
const stepOf = (o: Order) => STEP_OF[stageOf(o)] ?? 0;
// Satıcının işlem yapması gereken siparişler listenin başında durur.
const waitingOnSeller = (o: Order) => ["none", "label_ready", "cancelled"].includes(stageOf(o));

function ago(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "az önce";
  if (min < 60) return `${min} dk önce`;
  if (min < 48 * 60) return `${Math.round(min / 60)} sa önce`;
  return `${Math.round(min / 1440)} gün önce`;
}

function money(amount: number | null, currency: string | null) {
  if (amount === null) return "—";
  return `${amount.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} ${currency ?? ""}`;
}

function ExtensionBar({ items }: { items: ExtensionInfo[] }) {
  if (!items.length) {
    return (
      <div className="mb-5">
        <InfoCard
          title="Etsy eklentisi henüz bağlanmadı"
          text="Siparişlerin buraya gelmesi için eklentiyi VDS'ine kur, Client ID ve Lean anahtarını gir. Eklenti açık kaldıkça siparişler kendiliğinden gelir."
        />
        <Link href="/etsy/vds-rehberi" className="inline-block mt-2 text-sm text-[#ff8a50] hover:underline">Kurulum rehberine git →</Link>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2 mb-5">
      {items.map((e) => (
        <span
          key={e.etsyStoreId}
          className={cn(
            "inline-flex items-center gap-1.5 max-w-full text-xs px-3 py-1.5 rounded-full border",
            e.online ? "text-green-400 border-green-400/30 bg-green-400/10" : "text-red-400 border-red-400/30 bg-red-400/10"
          )}
        >
          {e.online ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
          Eklenti {e.online ? "çalışıyor" : "kapalı"} · son sinyal {ago(e.seenAt)}
          {e.lastError && <span className="text-stone-400">· {e.lastError}</span>}
        </span>
      ))}
    </div>
  );
}

function OrderCard({ o, onOpen, onLabelRetry }: { o: Order; onOpen: () => void; onLabelRetry: () => void }) {
  const stage = STAGES[stageOf(o)] ?? STAGES.none;
  const s = o.supplier;
  const canStart = !s || s.status === "cancelled";
  return (
    <article className="ln-kutu ln-siparis sm:flex-nowrap" data-bekliyor={waitingOnSeller(o)}>
      <span className="ln-foto" style={{ aspectRatio: "1" }}>
        {o.productImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={o.productImage} alt="" />
        )}
      </span>
      <div className="min-w-0 w-[calc(100%-7.5rem)] sm:w-auto sm:flex-1">
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <span className={cn("text-[11px] font-bold px-2 py-0.5 rounded-full border", stage.cls)}>{stage.label}</span>
          <span className="text-xs text-stone-500">#{o.receiptId} · {o.storeName ?? "Mağaza"} · {o.orderedAt ? ago(o.orderedAt) : ago(o.createdAt)}</span>
        </div>
        <p className="font-bold text-base line-clamp-2">{o.productTitle}</p>
        <p className="text-xs text-stone-500 mt-0.5">
          {money(o.total, o.currency)} · {[o.city, o.country].filter(Boolean).join(", ") || "adres yok"}
          {s && ` · ${s.typeName}`}
        </p>
        {s?.status !== "cancelled" && (
          <ol className="ln-yol" aria-label="Sipariş aşaması">
            {STEP_LABELS.map((label, i) => <li key={label} data-gecti={i <= stepOf(o)} aria-current={i === stepOf(o) ? "step" : undefined}>{label}</li>)}
          </ol>
        )}
        {o.addressMissing.length > 0 && canStart && (
          <p className="text-xs text-amber-400 mt-1">Alıcı bilgisi eksik: {o.addressMissing.join(", ")}</p>
        )}
        {s?.trackingNumber && (
          <div className="mt-2 rounded-lg border border-sky-400/30 bg-sky-400/5 p-2.5">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-stone-400 text-xs">Takip no:</span>
              <b className="font-mono break-all">{s.trackingNumber}</b>
              <button onClick={() => void navigator.clipboard.writeText(s.trackingNumber ?? "")} className="text-stone-500 hover:text-white" title="Kopyala">
                <Copy className="w-3.5 h-3.5" />
              </button>
              {s.carrier && <span className="text-xs text-stone-500">({s.carrier})</span>}
            </div>
            <p className="text-xs text-sky-300 mt-1">Tedarikçi ürünü çıkarınca bu takip numarasını Etsy&apos;ye girin.</p>
          </div>
        )}
        {s?.status === "label_pending" && s.error && (
          <p className="text-xs text-amber-400 mt-1">Etiket bekleniyor — yönetici kontrol ediyor, paran güvende.</p>
        )}
      </div>
      <div className="flex flex-row flex-wrap items-center sm:flex-col sm:items-end gap-2 w-full sm:w-auto sm:shrink-0">
        {canStart && (
          <button onClick={onOpen} disabled={o.addressMissing.length > 0} className="ln-cta">
            Tedarikçiye gönder
          </button>
        )}
        {s?.status === "label_ready" && (
          <button onClick={onOpen} className="ln-cta">
            Tedarikçi ücretini öde
          </button>
        )}
        {s?.labelFileId ? (
          <a href={`/api/etsy/supplier-files/${s.labelFileId}`} className="inline-flex items-center gap-1 text-xs text-stone-400 hover:text-white">
            <FileDown className="w-3.5 h-3.5" /> Etiket
          </a>
        ) : (
          s && ["label_ready", "sent", "in_production"].includes(s.status) && (
            <button onClick={onLabelRetry} className="text-xs text-stone-400 hover:text-white">Etiketi getir</button>
          )
        )}
      </div>
    </article>
  );
}

export default function EtsyOrdersPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [stage, setStage] = useState("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<Order | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/etsy/shop-orders", { cache: "no-store" }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as (Data & { error?: string }) | null;
    if (!res?.ok || !body) return setError(body?.error ?? "Siparişler yüklenemedi");
    setError("");
    setData(body);
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  async function retryLabel(o: Order) {
    if (!o.supplier) return;
    await fetch(`/api/etsy/supplier-orders/${o.supplier.id}/label`, { method: "POST" }).catch(() => null);
    await load();
  }

  const orders = data?.orders ?? [];
  const q = search.trim().toLowerCase();
  const filtered = orders.filter(
    (o) =>
      (stage === "all" || stageOf(o) === stage) &&
      (!q || o.receiptId.includes(q) || o.productTitle.toLowerCase().includes(q) || (o.storeName ?? "").toLowerCase().includes(q))
  ).sort((a, b) => Number(waitingOnSeller(b)) - Number(waitingOnSeller(a)));
  const count = (s: string) => orders.filter((o) => stageOf(o) === s).length;

  return (
    <EtsyReady>
      {() => (
        <div className="ln-etsy">
          <PageHeader title="Siparişlerim" subtitle="Etsy siparişlerin eklentiden kendiliğinden gelir. Ürün türünü seç, önce kargo, sonra tedarikçi ücretini öde — gerisini tedarikçi yapar." />
          {error && <p className="text-sm text-red-400 mb-4">{error}</p>}
          {data && !data.shippingConfigured && (
            <InfoCard title="Kargo sistemi henüz bağlanmadı" text="Yönetici kargo bağlantısını kurunca siparişleri tedarikçiye gönderebileceksin." />
          )}
          {data && <ExtensionBar items={data.extension} />}

          <div className="flex flex-wrap gap-2 mb-4">
            {[["all", `Tümü (${orders.length})`], ["none", `Yeni (${count("none")})`], ["label_ready", `Ödeme bekleyen (${count("label_ready")})`], ["sent", `Tedarikçide (${count("sent") + count("in_production")})`], ["shipped", `Kargolandı (${count("shipped")})`]].map(([k, label]) => (
              <button
                key={k}
                onClick={() => setStage(k)}
                aria-pressed={stage === k}
                className="ln-chip"
              >
                {label}
              </button>
            ))}
            <div className="relative w-full sm:w-auto sm:ml-auto flex-1 sm:flex-none min-w-[12rem]">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-stone-500" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Sipariş no, ürün, mağaza…" className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-sm" />
            </div>
            <button onClick={() => void load()} className="ln-chip" title="Yenile">
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          {!data ? (
            <p className="text-sm text-stone-400">Yükleniyor…</p>
          ) : filtered.length === 0 ? (
            <Empty text={orders.length ? "Bu filtrede sipariş yok." : "Henüz sipariş gelmedi. Eklenti çalıştığında Etsy siparişlerin burada görünür."} />
          ) : (
            <div className="grid gap-3">
              {filtered.map((o) => (
                <OrderCard key={o.id} o={o} onOpen={() => setOpen(o)} onLabelRetry={() => void retryLabel(o)} />
              ))}
            </div>
          )}

          {open && data && (
            <SupplierFlowModal
              order={open}
              types={data.types}
              balanceUsd={data.balanceUsd}
              onClose={() => setOpen(null)}
              onDone={() => {
                setOpen(null);
                void load();
              }}
            />
          )}
        </div>
      )}
    </EtsyReady>
  );
}
