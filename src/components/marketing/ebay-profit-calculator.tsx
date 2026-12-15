"use client";

import { useMemo, useState } from "react";
import { calculateEbayProfit, DEFAULT_FEE_PERCENT, type ProfitFormValues, type ProfitResult } from "@/lib/tools/ebay-profit";

const DEFAULT_FEE_TEXT = String(DEFAULT_FEE_PERCENT).replace(".", ",");

const INITIAL: ProfitFormValues = {
  cost: "",
  salePrice: "",
  feePercent: DEFAULT_FEE_TEXT,
  fixedFee: "",
  shipping: "",
};

interface FieldDef {
  key: keyof ProfitFormValues;
  label: string;
  hint: string;
  prefix: string;
}

const FIELDS: readonly FieldDef[] = [
  { key: "cost", label: "Ürün maliyeti", hint: "Ürünü kaça aldığın (USD).", prefix: "$" },
  { key: "salePrice", label: "eBay satış fiyatı", hint: "İlanda yazan satış fiyatı (USD).", prefix: "$" },
  {
    key: "feePercent",
    label: "eBay komisyon oranı",
    hint: `Kategoriye göre değişir; kendi oranını gir. Boş bırakırsan %${DEFAULT_FEE_TEXT} kullanılır.`,
    prefix: "%",
  },
  { key: "fixedFee", label: "Sipariş başına sabit ücret", hint: "İsteğe bağlı (USD). Boşsa sıfır sayılır.", prefix: "$" },
  { key: "shipping", label: "Kargo maliyeti", hint: "İsteğe bağlı (USD). Boşsa sıfır sayılır.", prefix: "$" },
];

const numberFormat = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n: number): string => `${n < 0 ? "-" : ""}$${numberFormat.format(Math.abs(n))}`;
const percent = (n: number): string => `%${numberFormat.format(n)}`;

function ResultRow({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  const color = tone === "good" ? "text-emerald-400" : tone === "bad" ? "text-rose-400" : "text-white";
  return (
    <div className="flex items-baseline justify-between gap-4 py-3" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
      <dt className="text-sm text-slate-400">{label}</dt>
      <dd className={`text-lg font-bold tabular-nums ${color}`}>{value}</dd>
    </div>
  );
}

function Results({ result }: { result: ProfitResult }) {
  const tone = result.isLoss ? "bad" : "good";
  return (
    <>
      <dl>
        <ResultRow label="eBay ücreti" value={money(result.feeAmount)} />
        <ResultRow label="Net kâr" value={money(result.netProfit)} tone={tone} />
        <ResultRow label="Kâr marjı" value={percent(result.marginPercent)} tone={tone} />
        <ResultRow
          label="Başabaş satış fiyatı"
          value={result.breakEvenPrice === null ? "Hesaplanamaz" : money(result.breakEvenPrice)}
        />
      </dl>
      {result.isLoss && (
        <p className="mt-3 text-sm text-rose-300">Bu fiyatla satarsan zarar edersin. Satış fiyatını başabaş fiyatın üstüne çıkar ya da maliyeti düşür.</p>
      )}
    </>
  );
}

/** Saf hesap + form; girdiler tarayıcıda kalır, ağ isteği yoktur. */
export function EbayProfitCalculator() {
  const [values, setValues] = useState<ProfitFormValues>(INITIAL);
  const isPristine = values.cost.trim() === "" && values.salePrice.trim() === "";
  const outcome = useMemo(() => (isPristine ? null : calculateEbayProfit(values)), [values, isPristine]);

  return (
    <div
      className="rounded-3xl p-5 sm:p-7 grid gap-8 md:grid-cols-2"
      style={{ background: "linear-gradient(180deg, rgba(15,14,24,0.9), rgba(7,7,12,0.95))", border: "1px solid rgba(59,130,246,0.25)" }}
    >
      <form className="space-y-4" onSubmit={(e) => e.preventDefault()} noValidate aria-label="eBay kâr hesaplama formu">
        {FIELDS.map((f) => (
          <div key={f.key}>
            <label htmlFor={`profit-${f.key}`} className="block text-sm font-semibold text-slate-200">
              {f.label}
            </label>
            <div className="mt-1.5 flex items-center rounded-xl overflow-hidden focus-within:ring-2 focus-within:ring-violet-500" style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.12)" }}>
              <span className="pl-3 pr-1 text-slate-400 select-none" aria-hidden>{f.prefix}</span>
              <input
                id={`profit-${f.key}`}
                name={f.key}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={values[f.key]}
                onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                aria-describedby={`profit-${f.key}-hint`}
                className="w-full bg-transparent px-2 py-3 text-[16px] text-white placeholder:text-slate-600 outline-none"
                placeholder="0,00"
              />
            </div>
            <p id={`profit-${f.key}-hint`} className="mt-1 text-xs text-slate-500">{f.hint}</p>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setValues(INITIAL)}
          className="text-sm text-slate-400 hover:text-white underline underline-offset-4 decoration-white/20 transition-colors"
        >
          Alanları temizle
        </button>
      </form>

      <section aria-labelledby="profit-results-title">
        <h2 id="profit-results-title" className="font-display display-wide text-xl font-extrabold">Sonuç</h2>
        <div className="mt-3" aria-live="polite" aria-atomic="true">
          {outcome === null && (
            <p className="text-sm text-slate-400 leading-relaxed">Ürün maliyetini ve satış fiyatını girince sonuçlar burada görünür.</p>
          )}
          {outcome !== null && !outcome.ok && <p className="text-sm text-amber-300 leading-relaxed">{outcome.error}</p>}
          {outcome !== null && outcome.ok && <Results result={outcome.result} />}
        </div>
        <p className="mt-4 text-xs text-slate-500 leading-relaxed">
          Bu sonuç bir tahmindir; vergi, iade, kur farkı ve reklam gibi kalemleri içermez.
        </p>
      </section>
    </div>
  );
}
