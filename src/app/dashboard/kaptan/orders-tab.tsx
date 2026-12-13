"use client";

// Kaptan Paneli → Siparişler: bütün auto order'lar (başarılı + takılan). Takılanı Kaptan
// şirket hesabından elle verir. Para / satıcı bilgisi yok; adres yalnız elle verilecek siparişte.
import { useCallback, useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Hand, Loader2, RotateCcw, Undo2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { hoursSince } from "@/lib/kaptan/day";
import { ORDER_OVERDUE_HOURS } from "@/lib/kaptan/tasks-measure";

export interface KaptanOrder {
  id: string;
  ebayOrderId: string | null;
  createdAt: string;
  status: { key: string; label: string; tone: "ok" | "warn" | "bad" | "info" };
  error: string | null;
  market: string;
  currency: string;
  asin: string | null;
  title: string | null;
  imageUrl: string | null;
  knownPrice: number | null;
  amazonUrl: string | null;
  amazonOrderId: string | null;
  amazonTotal: number | null;
  placedBy: string | null;
  placedAt: string | null;
  zipUsed: string | null;
  trackingNumber: string | null;
  lostHunt: string | null;
  /** Bu siparişi ben mi kilitledim / başka Kaptan mı (kimliği dönmez) */
  lockedByMe: boolean;
  lockedByOther: boolean;
  /** Kontrol bekleyen ama ücreti hiç çekilmemiş: "verilmiş" demek için toplam gerekir */
  needsTotal: boolean;
  shipTo: {
    name: string | null;
    line1: string | null;
    line2: string | null;
    city: string | null;
    state: string | null;
    zip: string | null;
    country: string | null;
    phone: string | null;
  } | null;
}

type Filter = "attention" | "queue" | "placed" | "all";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "attention", label: "Elle bakılacak" },
  { key: "queue", label: "Sırada" },
  { key: "placed", label: "Verilenler" },
  { key: "all", label: "Hepsi" },
];
const TONE: Record<KaptanOrder["status"]["tone"], string> = {
  ok: "text-emerald-300 bg-emerald-500/10 border-emerald-500/30",
  warn: "text-amber-300 bg-amber-500/10 border-amber-500/30",
  bad: "text-rose-300 bg-rose-500/10 border-rose-500/30",
  info: "text-sky-300 bg-sky-500/10 border-sky-500/30",
};
const SYMBOL: Record<string, string> = { USD: "$", GBP: "£" };
const PLACED_BY: Record<string, string> = { bot: "Bot", operator: "Kaptan", seller: "Satıcı" };
const LOST: Record<string, string> = {
  missing: "⚠ Kayıp avı: Amazon'da bulunamadı",
  cancelled: "⚠ Kayıp avı: Amazon'da iptal",
  no_tracking_yet: "Kayıp avı: 3 gündür kargoya verilmemiş",
};
const AMZ_ID = /^\d{3}-\d{7}-\d{7}$/;
const REFRESH_MS = 60_000;

class ApiError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

async function post(id: string, body: Record<string, unknown>) {
  const r = await fetch(`/api/kaptan/orders/${id}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(j.error || "İşlem yapılamadı", j.code);
  return j;
}

function addressText(s: NonNullable<KaptanOrder["shipTo"]>) {
  return [s.name, s.line1, s.line2, [s.city, s.state, s.zip].filter(Boolean).join(" "), s.country, s.phone]
    .filter(Boolean)
    .join("\n");
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
      className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-white"
    >
      {done ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {done ? "Kopyalandı" : label}
    </button>
  );
}

function PlaceForm({ o, onDone }: { o: KaptanOrder; onDone: (msg: string) => void }) {
  const [amz, setAmz] = useState("");
  const [total, setTotal] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Toplam beklenenin 2 katından fazlaysa sunucu onay ister (para birimi / basamak hatası)
  const [highMsg, setHighMsg] = useState<string | null>(null);
  const [confirmHigh, setConfirmHigh] = useState(false);
  const sym = SYMBOL[o.currency] ?? "";

  async function submit() {
    const n = Number(total.replace(",", "."));
    if (!AMZ_ID.test(amz.trim())) return setErr("Amazon sipariş no: 123-1234567-1234567");
    if (!(n > 0)) return setErr("Ödeme sayfasındaki toplamı gir");
    if (highMsg && !confirmHigh) return setErr("Toplamı doğruladığını işaretle ya da düzelt");
    setBusy(true);
    setErr(null);
    try {
      const r = await post(o.id, { action: "placed", amazonOrderId: amz.trim(), totalLocal: n, ...(confirmHigh ? { confirmHigh: true } : {}) });
      onDone(r.charged ? "Kaydedildi — tutar satıcıdan çekildi" : "Kaydedildi — satıcı bakiyesi yetmedi, Lean'e haber gitti");
    } catch (e) {
      if (e instanceof ApiError && e.code === "HIGH_TOTAL") {
        setHighMsg(e.message);
        setConfirmHigh(false);
      } else {
        setErr(e instanceof Error ? e.message : "Kaydedilemedi");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 rounded-lg border border-slate-700/60 bg-slate-950/40 p-3 space-y-2">
      <p className="text-xs text-slate-400">Şirket hesabından sipariş verdiysen numarayı ve ödeme sayfasındaki <b>toplamı</b> yaz:</p>
      <div className="flex flex-wrap gap-2">
        <input
          value={amz}
          onChange={(e) => setAmz(e.target.value)}
          placeholder="Amazon sipariş no"
          className="flex-1 min-w-[180px] rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm font-mono focus:border-cyan-500 outline-none"
        />
        <div className="flex items-center rounded-lg bg-slate-900 border border-slate-700 focus-within:border-cyan-500">
          <span className="pl-3 text-sm text-slate-400">{sym}</span>
          <input
            value={total}
            onChange={(e) => {
              setTotal(e.target.value);
              setHighMsg(null);
              setConfirmHigh(false);
            }}
            inputMode="decimal"
            placeholder="Toplam"
            className="w-24 bg-transparent px-2 py-2 text-sm outline-none"
          />
        </div>
        <button
          disabled={busy}
          onClick={() => void submit()}
          className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-gradient-to-r from-cyan-600 to-violet-600 hover:brightness-110 disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Elle verdim
        </button>
      </div>
      {highMsg && (
        <label className="flex items-start gap-2 text-xs text-amber-200 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2">
          <input type="checkbox" checked={confirmHigh} onChange={(e) => setConfirmHigh(e.target.checked)} className="mt-0.5" />
          <span>
            {highMsg} <b>Evet, doğru</b>
          </span>
        </label>
      )}
      {err && <p className="text-xs text-rose-300">{err}</p>}
    </div>
  );
}

function CheckForm({ o, onDone }: { o: KaptanOrder; onDone: (msg: string) => void }) {
  const [amz, setAmz] = useState("");
  const [total, setTotal] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sym = SYMBOL[o.currency] ?? "";

  async function run(placed: boolean) {
    if (placed && !AMZ_ID.test(amz.trim())) return setErr("Amazon sipariş no: 123-1234567-1234567");
    const n = Number(total.replace(",", "."));
    if (placed && o.needsTotal && !(n > 0)) return setErr("Ödeme sayfasındaki toplamı gir");
    setBusy(true);
    setErr(null);
    try {
      await post(
        o.id,
        placed
          ? { action: "check_placed", amazonOrderId: amz.trim(), ...(o.needsTotal ? { totalLocal: n } : {}) }
          : { action: "check_not_placed" }
      );
      onDone(placed ? "Verildi olarak işaretlendi" : "Verilmedi — ücret satıcıya iade edildi, elle ver ya da bot denesin");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/5 p-3 space-y-2">
      <p className="text-xs text-rose-200">
        Bot &quot;siparişi ver&quot;e bastıktan sonra koptu. Şirket Amazon hesabında <b>Siparişlerim</b>&apos;e bak: bu ürün bu adrese verilmiş mi?
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          value={amz}
          onChange={(e) => setAmz(e.target.value)}
          placeholder="Verildiyse Amazon sipariş no"
          className="flex-1 min-w-[180px] rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm font-mono focus:border-cyan-500 outline-none"
        />
        {o.needsTotal && (
          <div className="flex items-center rounded-lg bg-slate-900 border border-slate-700 focus-within:border-cyan-500">
            <span className="pl-3 text-sm text-slate-400">{sym}</span>
            <input
              value={total}
              onChange={(e) => setTotal(e.target.value)}
              inputMode="decimal"
              placeholder="Ödenen toplam"
              className="w-28 bg-transparent px-2 py-2 text-sm outline-none"
            />
          </div>
        )}
        <button disabled={busy} onClick={() => void run(true)} className="text-xs font-bold px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50">
          Verilmiş
        </button>
        <button disabled={busy} onClick={() => void run(false)} className="inline-flex items-center gap-1 text-xs font-bold px-3 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 disabled:opacity-50">
          <X className="w-3.5 h-3.5" /> Verilmemiş
        </button>
      </div>
      {err && <p className="text-xs text-rose-300">{err}</p>}
    </div>
  );
}

function OrderCard({ o, onChanged }: { o: KaptanOrder; onChanged: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const sym = SYMBOL[o.currency] ?? "";
  const canClaim = ["failed", "escalated", "no_price"].includes(o.status.key);
  const showAddress = o.shipTo && (o.lockedByMe || o.status.key === "check");
  // Henüz Amazon'da verilmemiş sipariş ne kadardır bekliyor?
  const waiting = !o.amazonOrderId && !o.trackingNumber && o.status.key !== "cancelled";
  const waitedHours = waiting ? hoursSince(new Date(o.createdAt), new Date()) : 0;
  const lateHours = waitedHours - ORDER_OVERDUE_HOURS;

  async function act(action: "retry" | "claim" | "release", doneMsg: string) {
    setBusy(true);
    try {
      await post(o.id, { action });
      onChanged(doneMsg);
    } catch (e) {
      onChanged(e instanceof Error ? e.message : "Olmadı");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 sm:p-4 flex gap-3 sm:gap-4">
      {o.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={o.imageUrl} alt="" className="w-14 h-14 sm:w-20 sm:h-20 rounded-lg object-cover border border-slate-700 shrink-0" />
      ) : (
        <div className="w-14 h-14 sm:w-20 sm:h-20 rounded-lg bg-slate-800 shrink-0" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <span className={cn("text-[11px] font-bold px-2 py-0.5 rounded-full border", TONE[o.status.tone])}>{o.status.label}</span>
          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">{o.market}</span>
          {waiting && lateHours >= 0 && (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full border border-rose-500/50 bg-rose-500/15 text-rose-200">
              24 saat geçti ({lateHours} sa gecikme)
            </span>
          )}
          {waiting && lateHours < 0 && (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">{waitedHours} sa bekliyor</span>
          )}
          <span className="text-xs text-slate-500">
            #{o.ebayOrderId ?? o.id.slice(-6)} · {new Date(o.createdAt).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}
          </span>
        </div>
        <p className="font-semibold text-sm line-clamp-2">{o.title ?? o.asin ?? "Ürün"}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-xs text-slate-400">
          {o.asin && <span className="font-mono">{o.asin}</span>}
          {o.knownPrice != null && <span>Bilinen fiyat {sym}{o.knownPrice.toFixed(2)}</span>}
          {o.amazonOrderId && <span className="font-mono text-slate-300 break-all">{o.amazonOrderId}</span>}
          {o.amazonTotal != null && <span>Ödenen {sym}{o.amazonTotal.toFixed(2)}</span>}
          {o.placedBy && <span>Veren: {PLACED_BY[o.placedBy] ?? o.placedBy}</span>}
          {o.zipUsed && <span>Posta kodu: {o.zipUsed}</span>}
          {o.trackingNumber && <span className="font-mono break-all">Takip {o.trackingNumber}</span>}
        </div>
        {o.error && <p className="text-xs text-amber-200 mt-1">{o.error}</p>}
        {o.lostHunt && LOST[o.lostHunt] && <p className="text-xs text-rose-300 mt-1">{LOST[o.lostHunt]}</p>}

        {o.shipTo && showAddress && (
          <div className="mt-3 rounded-lg bg-slate-950/40 border border-slate-800 p-3">
            <div className="flex items-center justify-between mb-1">
              <p className="text-xs font-bold text-slate-300">Alıcı adresi</p>
              <CopyButton text={addressText(o.shipTo)} label="Adresi kopyala" />
            </div>
            <pre className="text-xs text-slate-300 whitespace-pre-wrap font-sans">{addressText(o.shipTo)}</pre>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 mt-3">
          {o.amazonUrl && (
            <a href={o.amazonUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-white">
              <ExternalLink className="w-3.5 h-3.5" /> Amazon&apos;da aç
            </a>
          )}
          {canClaim && (
            <>
              <button
                disabled={busy}
                onClick={() => void act("claim", "Sipariş sende — adresi aç, Amazon'dan ver")}
                className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-gradient-to-r from-cyan-600 to-violet-600 hover:brightness-110 disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Hand className="w-3.5 h-3.5" />} Ben veriyorum
              </button>
              <button disabled={busy} onClick={() => void act("retry", "Bot tekrar deneyecek")} className="inline-flex items-center gap-1 text-xs font-semibold text-violet-300 hover:text-white disabled:opacity-50">
                <RotateCcw className="w-3.5 h-3.5" /> Bot tekrar denesin
              </button>
            </>
          )}
          {o.lockedByMe && (
            <button disabled={busy} onClick={() => void act("release", "Vazgeçtin — sipariş tekrar serbest")} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-300 hover:text-white disabled:opacity-50">
              <Undo2 className="w-3.5 h-3.5" /> Vazgeç
            </button>
          )}
          {o.lockedByOther && <span className="text-xs font-semibold text-sky-300">Başka bir Kaptan veriyor</span>}
        </div>
        {o.lockedByMe && <PlaceForm o={o} onDone={onChanged} />}
        {o.status.key === "check" && <CheckForm o={o} onDone={onChanged} />}
      </div>
    </div>
  );
}

export function OrdersTab({ onChanged }: { onChanged: () => void }) {
  const [filter, setFilter] = useState<Filter>("attention");
  const [orders, setOrders] = useState<KaptanOrder[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/kaptan/orders?filter=${filter}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Siparişler alınamadı");
      setOrders(j.orders ?? []);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Siparişler alınamadı");
    }
  }, [filter]);

  useEffect(() => {
    setOrders(null);
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  function changed(m: string) {
    setMsg(m);
    void load();
    onChanged();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={cn(
              "text-xs font-semibold px-3 py-1.5 rounded-full border transition-colors",
              filter === f.key ? "bg-cyan-500/15 border-cyan-500/40 text-white" : "border-slate-700 text-slate-400 hover:text-white"
            )}
          >
            {f.label}
          </button>
        ))}
      </div>
      {msg && <p className="text-sm text-emerald-300">{msg}</p>}
      {err && <p className="text-sm text-rose-300">{err}</p>}
      {!orders && !err && (
        <p className="text-sm text-slate-400 inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
        </p>
      )}
      {orders && orders.length === 0 && (
        <p className="text-sm text-slate-400">{filter === "attention" ? "Elle bakılacak sipariş yok — bot hepsini veriyor ⚓" : "Bu listede sipariş yok."}</p>
      )}
      <div className="space-y-3">
        {orders?.map((o) => <OrderCard key={o.id} o={o} onChanged={changed} />)}
      </div>
    </div>
  );
}
