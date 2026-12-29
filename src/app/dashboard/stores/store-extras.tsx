"use client";

// Mağaza kartı eklentileri: Reklam (Promoted Listings Standard), İlan politikaları, Mağaza kurulumu.
// Veri: GET /api/ebay/accounts (kimlikler gelmez; yalnız var/yok bilgisi).
import { useState } from "react";
import { CheckCircle2, Circle, ChevronDown, Megaphone, ShieldCheck, ListChecks, AlertCircle, Tag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, formatDate } from "@/lib/utils";
import { LEAN_POLICY_RULES, POLICY_NAMES } from "@/lib/ebay/policy-defaults";
import { ShipFromSection, type ShipFromInfo } from "./ship-from-section";
import { RecheckSection } from "./recheck-section";
import { AD_RATE_MAX, AD_RATE_MIN, ADS_MIN_SCOPE_VERSION } from "@/lib/ebay/marketing-core";

export interface StoreExtrasAccount {
  id: string;
  isActive: boolean;
  limitsCheckedAt: string | null;
  oauthScopeVersion: number;
  adsEnabled: boolean;
  adRatePct: number;
  adsSyncedAt: string | null;
  autoOfferEnabled: boolean;
  ads: { campaignReady: boolean; adCount: number | null; eligible: number; lastDetail: string | null; lastRunAt: string | null };
  shipFrom: ShipFromInfo;
  policies: { fulfillment: boolean; payment: boolean; returns: boolean; location: boolean };
}

interface AdsProps {
  a: StoreExtrasAccount;
  onChanged: () => void;
  onReconnect: () => void;
}

interface Props extends Omit<AdsProps, "a"> {
  account: StoreExtrasAccount;
}

const sectionCls = "rounded-xl bg-slate-800/40 border border-slate-700/40 p-3 space-y-2";

export function StoreExtras({ account: a, onChanged, onReconnect }: Props) {
  return (
    <div className="space-y-2.5">
      <RecheckSection id={a.id} onChanged={onChanged} />
      <AdsSection a={a} onChanged={onChanged} onReconnect={onReconnect} />
      <OffersSection a={a} onChanged={onChanged} />
      <ShipFromSection id={a.id} info={a.shipFrom} onChanged={onChanged} />
      <PoliciesSection a={a} />
      <SetupSection a={a} />
    </div>
  );
}

// ─── Reklam ─────────────────────────────────────────────────────────────────
function AdsSection({ a, onChanged, onReconnect }: AdsProps) {
  const [rate, setRate] = useState(String(a.adRatePct));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const needsReconnect = a.oauthScopeVersion < ADS_MIN_SCOPE_VERSION;
  const rateNum = parseFloat(rate);
  const rateValid = Number.isFinite(rateNum) && rateNum >= AD_RATE_MIN && rateNum <= AD_RATE_MAX;

  async function save(adsEnabled: boolean, withRate: boolean) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/ebay/accounts/${a.id}/ads`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adsEnabled, ...(withRate ? { adRatePct: rateNum } : {}) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Kaydedilemedi");
      setMsg(adsEnabled ? "Kaydedildi. İlk reklam ekleme birkaç dakika içinde başlar." : "Reklam kapatıldı.");
      onChanged();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={sectionCls}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-white flex items-center gap-1.5">
          <Megaphone className="h-4 w-4 text-violet-400" /> Reklam
        </p>
        <button
          type="button"
          role="switch"
          aria-checked={a.adsEnabled}
          aria-label="Reklamı aç/kapat"
          disabled={busy || (needsReconnect && !a.adsEnabled) || (!a.adsEnabled && !rateValid)}
          onClick={() => save(!a.adsEnabled, !a.adsEnabled)}
          className={cn(
            "relative h-6 w-11 rounded-full transition-colors disabled:opacity-40",
            a.adsEnabled ? "bg-violet-600" : "bg-slate-600"
          )}
        >
          <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all", a.adsEnabled ? "left-[22px]" : "left-0.5")} />
        </button>
      </div>

      {needsReconnect ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-amber-300">
          <AlertCircle className="h-3.5 w-3.5" /> Reklam için mağazayı yeniden bağla (yeni eBay izni gerekiyor).
          <Button size="sm" variant="ghost" onClick={onReconnect}>
            Yeniden bağla
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-slate-400" htmlFor={`ad-rate-${a.id}`}>
              Reklam oranı (%{AD_RATE_MIN}–{AD_RATE_MAX})
            </label>
            <input
              id={`ad-rate-${a.id}`}
              type="number"
              min={AD_RATE_MIN}
              max={AD_RATE_MAX}
              step={0.1}
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              className="w-20 rounded-lg bg-slate-900/60 border border-slate-700/50 px-2 py-1 text-sm text-white focus:outline-none focus:border-violet-500/60"
            />
            {a.adsEnabled && (
              <Button size="sm" variant="ghost" onClick={() => save(true, true)} loading={busy} disabled={!rateValid || rateNum === a.adRatePct}>
                Oranı kaydet
              </Button>
            )}
          </div>
          {!rateValid && <p className="text-xs text-red-300">Oran {AD_RATE_MIN} ile {AD_RATE_MAX} arasında olmalı.</p>}
          <p className="text-xs text-violet-300/90">
            {(a.ads.adCount ?? 0).toLocaleString("tr-TR")} / {a.ads.eligible.toLocaleString("tr-TR")} ilan reklamlı
            {a.ads.adCount === null && a.adsEnabled && " (ilk eşitleme bekleniyor)"}
          </p>
          {a.adsEnabled && a.ads.eligible === 0 && (
            <p className="text-[11px] text-slate-400">Henüz yayında ilan yok — ilan çıkınca reklamlar günlük eşitlemede otomatik eklenir.</p>
          )}
          {a.adsEnabled && a.ads.lastDetail?.startsWith("HATA") && (
            <p className="text-[11px] text-amber-300">
              eBay reklamı şu an eklemedi (yeni satıcı hesapları reklama genelde bir süre sonra uygun olur). Sistem günde bir kez kendiliğinden
              tekrar dener; bir şey yapman gerekmez.
            </p>
          )}
        </>
      )}

      <p className="text-[11px] leading-relaxed text-slate-500">
        Ücret yalnız reklamlı ilan SATILINCA, satış fiyatının seçtiğin oranı kadar alınır (satılmazsa ücret yok). Oran değişikliği yalnız
        bundan sonra eklenen reklamlara uygulanır; mevcut reklamların oranı değişmez. Reklamı kapatırsan yeni ilan eklenmez ama eBay&apos;deki
        mevcut reklamlar silinmez. Reklama uygun olmayan ilanlar atlanır.
      </p>
      {a.ads.lastDetail && (
        <p className="text-[11px] text-slate-500">
          Son eşitleme{a.ads.lastRunAt ? ` (${formatDate(a.ads.lastRunAt)})` : ""}: {a.ads.lastDetail}
        </p>
      )}
      {msg && <p className="text-xs text-slate-300">{msg}</p>}
    </div>
  );
}

// ─── Otomatik teklif ────────────────────────────────────────────────────────
function OffersSection({ a, onChanged }: Pick<AdsProps, "a" | "onChanged">) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function toggle() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/ebay/accounts/${a.id}/offers`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoOfferEnabled: !a.autoOfferEnabled }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Kaydedilemedi");
      onChanged();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={sectionCls}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-white flex items-center gap-1.5">
          <Tag className="h-4 w-4 text-violet-400" /> Otomatik teklif
        </p>
        <button
          type="button"
          role="switch"
          aria-checked={a.autoOfferEnabled}
          aria-label="Otomatik teklifi aç/kapat"
          disabled={busy}
          onClick={toggle}
          className={cn(
            "relative h-6 w-11 rounded-full transition-colors disabled:opacity-40",
            a.autoOfferEnabled ? "bg-violet-600" : "bg-slate-600"
          )}
        >
          <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all", a.autoOfferEnabled ? "left-[22px]" : "left-0.5")} />
        </button>
      </div>
      <p className="text-[11px] leading-relaxed text-slate-500">
        Ürününü takibe alan alıcıya %5 ile %10 arası indirimli, 2 gün geçerli teklif gönderilir. Komisyon ve reklam payından sonra
        kâr yetmiyorsa ya da Amazon fiyatı güncel değilse teklif gitmez.
      </p>
      {msg && <p role="alert" className="text-xs text-red-300">{msg}</p>}
    </div>
  );
}

// ─── İlan politikaları ──────────────────────────────────────────────────────
function PoliciesSection({ a }: { a: StoreExtrasAccount }) {
  const p = a.policies;
  const rows: Array<{ ok: boolean; label: string; detail: string }> = [
    { ok: p.fulfillment, label: POLICY_NAMES.fulfillment, detail: `kargoya verme ${LEAN_POLICY_RULES.handlingDays} iş günü, ücretsiz kargo` },
    { ok: p.payment, label: POLICY_NAMES.payment, detail: "hemen ödeme zorunlu" },
    { ok: p.returns, label: POLICY_NAMES.return, detail: `${LEAN_POLICY_RULES.returnDays} gün${LEAN_POLICY_RULES.returnShippingPayer === "SELLER" ? " ücretsiz" : ""} iade` },
    { ok: p.location, label: "Depo konumu", detail: "ürünün çıktığı yer" },
  ];
  return (
    <div className={sectionCls}>
      <p className="text-sm font-semibold text-white flex items-center gap-1.5">
        <ShieldCheck className="h-4 w-4 text-violet-400" /> İlan politikaları
      </p>
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.label} className="flex items-start gap-1.5 text-xs">
            {r.ok ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mt-0.5 flex-shrink-0" /> : <Circle className="h-3.5 w-3.5 text-slate-600 mt-0.5 flex-shrink-0" />}
            <span className={r.ok ? "text-slate-200" : "text-slate-500"}>
              {r.label} <span className="text-slate-500">— {r.ok ? r.detail : "henüz kurulmadı"}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ─── Mağaza kurulumu ────────────────────────────────────────────────────────
function SetupSection({ a }: { a: StoreExtrasAccount }) {
  const [open, setOpen] = useState(false);
  const p = a.policies;
  const policiesDone = p.fulfillment && p.payment && p.returns;

  const steps = [
    { ok: true, label: "eBay mağazası bağlı" },
    { ok: policiesDone, label: "Kargo / ödeme / iade politikaları kuruldu" },
    { ok: p.location, label: "Depo konumu tanımlı" },
    { ok: Boolean(a.limitsCheckedAt), label: "Satış limitleri okundu", extra: a.limitsCheckedAt ? formatDate(a.limitsCheckedAt) : undefined },
    { ok: a.oauthScopeVersion >= ADS_MIN_SCOPE_VERSION, label: "Reklam/analiz izni (sürüm 2)" },
    { ok: a.isActive, label: "Mağaza aktif" },
  ];
  const doneCount = steps.filter((s) => s.ok).length;

  return (
    <div className={sectionCls}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="w-full flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-white flex items-center gap-1.5">
          <ListChecks className="h-4 w-4 text-violet-400" /> Mağaza kurulumu
          <span className="text-xs font-normal text-slate-400">
            {doneCount}/{steps.length}
          </span>
        </span>
        <ChevronDown className={cn("h-4 w-4 text-slate-400 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-2.5 pt-1">
          <ul className="space-y-1">
            {steps.map((s) => (
              <li key={s.label} className="flex items-start gap-1.5 text-xs">
                {s.ok ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mt-0.5 flex-shrink-0" /> : <Circle className="h-3.5 w-3.5 text-slate-600 mt-0.5 flex-shrink-0" />}
                <span className={s.ok ? "text-slate-200" : "text-slate-500"}>
                  {s.label}
                  {s.extra && <span className="text-slate-500"> — {s.extra}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
