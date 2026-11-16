"use client";

import { useEffect, useState } from "react";
import { FileText, Loader2, ChevronDown, ChevronUp } from "lucide-react";
import { SHOPIFY_ACCENT } from "@/components/shopify/shared";
import type { StoreSetupContent, StoreSetupInput } from "@/lib/shopify/store-setup";

interface ApplyStep {
  step: string;
  ok: boolean;
  error?: string;
}

const DEFAULTS: StoreSetupInput = {
  storeName: "",
  supportEmail: "",
  niche: "",
  processingDaysMax: 3,
  deliveryDaysMin: 7,
  deliveryDaysMax: 15,
  returnWindowDays: 30,
  returnShippingPaidBy: "customer",
};

/** Sunucunun ürettiği HTML'i önizlemede yalnız DÜZ METİN olarak gösterir (çalıştırmaz). */
function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html.replace(/<\/(p|h3|li)>/g, "</$1>\n"), "text/html");
  return (doc.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Mağaza kurulumu: iade/kargo/iletişim politikaları + Hakkımızda/SSS/İletişim sayfaları.
 * Önce önizle, sonra tek tıkla mağazaya uygula.
 */
export function StoreSetupPanel({ accountId, shopDomain }: { accountId: string; shopDomain: string }) {
  const [open, setOpen] = useState(false);
  const [input, setInputState] = useState<StoreSetupInput>({ ...DEFAULTS, storeName: shopDomain.replace(/\.myshopify\.com$/, "") });
  const [content, setContent] = useState<StoreSetupContent | null>(null);
  const [appliedAt, setAppliedAt] = useState<string | null>(null);
  const [steps, setSteps] = useState<ApplyStep[] | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);
  const [err, setErr] = useState("");

  // Form değişince eski önizleme geçersiz: uygulanan metin formdakiyle aynı olmalı
  const setInput: typeof setInputState = (v) => { setInputState(v); setContent(null); setSteps(null); };

  useEffect(() => {
    if (!open) return;
    fetch(`/api/shopify/accounts/${accountId}/store-setup`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.draft) { setInputState(j.draft.input); setContent(j.draft.content); }
        if (j?.appliedAt) setAppliedAt(j.appliedAt);
      })
      .catch(() => {});
  }, [open, accountId]);

  async function call(action: "preview" | "apply", overwrite = false): Promise<void> {
    setBusy(action); setErr(""); setSteps(null);
    try {
      const res = await fetch(`/api/shopify/accounts/${accountId}/store-setup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "preview" ? { action, input } : { action, overwrite }),
      });
      const j = await res.json().catch(() => ({}));
      if (action === "apply" && j.needsConfirm) {
        const ok = confirm(
          `Mağazanda bunlar zaten var ve DEĞİŞTİRİLECEK:\n\n${(j.existing as string[]).join("\n")}\n\nDevam edilsin mi?`
        );
        setBusy(null);
        if (ok) await call("apply", true);
        return;
      }
      if (action === "preview") {
        if (!res.ok) { setErr(j.error ?? "Önizleme oluşturulamadı"); return; }
        setContent(j.content);
      } else {
        if (j.results) { setSteps(j.results); if (j.results.every((s: ApplyStep) => s.ok)) setAppliedAt(new Date().toISOString()); }
        if (!res.ok && !j.results) setErr(j.error ?? "Uygulanamadı");
      }
    } catch {
      setErr("Bağlantı hatası — tekrar dene");
    } finally {
      setBusy(null);
    }
  }

  const num = (k: keyof StoreSetupInput) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setInput((d) => ({ ...d, [k]: Number(e.target.value) }));
  const field = "w-full rounded-lg bg-white/5 border border-white/10 px-2 py-1.5 text-xs text-white outline-none";

  return (
    <div className="mt-4 pt-4 border-t border-white/5">
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between gap-4 text-left">
        <span className="min-w-0">
          <span className="text-sm font-semibold flex items-center gap-2">
            <FileText className="h-4 w-4" style={{ color: SHOPIFY_ACCENT }} /> Mağaza kurulumu
          </span>
          <span className="block text-xs text-slate-500 mt-0.5">
            {appliedAt
              ? `Uygulandı (${new Date(appliedAt).toLocaleDateString("tr-TR")}) — iade/kargo politikaları ve sayfalar hazır.`
              : "İade, kargo, iletişim politikaları ve Hakkımızda / SSS / İletişim sayfalarını tek tıkla kur."}
          </span>
        </span>
        {open ? <ChevronUp className="h-4 w-4 text-slate-500" /> : <ChevronDown className="h-4 w-4 text-slate-500" />}
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="text-[11px] text-slate-500">Mağaza adı
              <input className={field} value={input.storeName} onChange={(e) => setInput((d) => ({ ...d, storeName: e.target.value }))} />
            </label>
            <label className="text-[11px] text-slate-500">Destek e-postası (müşteri görür)
              <input className={field} type="email" value={input.supportEmail} onChange={(e) => setInput((d) => ({ ...d, supportEmail: e.target.value }))} />
            </label>
            <label className="text-[11px] text-slate-500 sm:col-span-2">Ne satıyorsun? (isteğe bağlı, İngilizce — ör. &quot;home and kitchen gadgets&quot;)
              <input className={field} value={input.niche} onChange={(e) => setInput((d) => ({ ...d, niche: e.target.value }))} />
            </label>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <label className="text-[11px] text-slate-500">Hazırlık (en fazla gün)
              <input className={field} type="number" min={1} max={10} value={input.processingDaysMax} onChange={num("processingDaysMax")} />
            </label>
            <label className="text-[11px] text-slate-500">Teslimat en az (gün)
              <input className={field} type="number" min={1} max={60} value={input.deliveryDaysMin} onChange={num("deliveryDaysMin")} />
            </label>
            <label className="text-[11px] text-slate-500">Teslimat en fazla (gün)
              <input className={field} type="number" min={1} max={60} value={input.deliveryDaysMax} onChange={num("deliveryDaysMax")} />
            </label>
            <label className="text-[11px] text-slate-500">İade süresi (gün)
              <input className={field} type="number" min={14} max={90} value={input.returnWindowDays} onChange={num("returnWindowDays")} />
            </label>
          </div>
          <label className="text-[11px] text-slate-500 block">İade kargosunu kim öder?
            <select
              className={field}
              value={input.returnShippingPaidBy}
              onChange={(e) => setInput((d) => ({ ...d, returnShippingPaidBy: e.target.value as "customer" | "store" }))}
            >
              <option value="customer" className="bg-slate-900">Müşteri (hasarlı/yanlış üründe biz)</option>
              <option value="store" className="bg-slate-900">Mağaza</option>
            </select>
          </label>
          <p className="text-[10px] text-slate-500">
            Teslimat süresini tedarikçinin gerçek süresine göre yaz — ABD&apos;ye genelde 7-15 iş günü. Yanlış süre müşteri şikayeti ve iade demektir.
            Uygulamadan önce metinleri oku: buradaki sözleri (iade, hasarlı ürün, kayıp kargo) müşterine vermiş olursun.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => call("preview")} disabled={busy !== null}
              className="text-xs font-bold rounded-lg px-3 py-1.5 bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-50 inline-flex items-center gap-1.5">
              {busy === "preview" && <Loader2 className="h-3 w-3 animate-spin" />} Metinleri önizle
            </button>
            {content && (
              <button onClick={() => call("apply")} disabled={busy !== null}
                className="text-xs font-bold rounded-lg px-3 py-1.5 text-black disabled:opacity-50 inline-flex items-center gap-1.5"
                style={{ background: SHOPIFY_ACCENT }}>
                {busy === "apply" && <Loader2 className="h-3 w-3 animate-spin" />} Mağazaya uygula
              </button>
            )}
          </div>
          {err && <p className="text-xs text-red-400">{err}</p>}

          {steps && (
            <ul className="text-[11px] space-y-0.5">
              {steps.map((s) => (
                <li key={s.step} className={s.ok ? "text-emerald-400" : "text-red-400"}>
                  {s.ok ? "✓" : "✗"} {s.step}{s.error ? ` — ${s.error}` : ""}
                </li>
              ))}
              {steps.some((s) => !s.ok) && (
                <li className="text-slate-500">Yetki hatası varsa mağazayı bir kez yeniden bağla (yeni izinler gerekiyor).</li>
              )}
            </ul>
          )}

          {content && (
            <div className="space-y-2">
              {[...content.policies, ...content.pages].map((c) => (
                <details key={c.title} className="rounded-lg bg-white/5 border border-white/5 p-2">
                  <summary className="text-xs font-semibold cursor-pointer">{c.title}</summary>
                  <p className="text-[11px] text-slate-400 mt-1.5 whitespace-pre-line">{htmlToText(c.body)}</p>
                </details>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
