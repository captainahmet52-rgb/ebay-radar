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
  return (
    <div className="mk-res-row">
      <dt>{label}</dt>
      <dd className={tone ? `is-${tone}` : undefined}>{value}</dd>
    </div>
  );
}

function Results({ result }: { result: ProfitResult }) {
  const tone = result.isLoss ? "bad" : "good";
  return (
    <>
      <dl className="mk-res">
        <ResultRow label="eBay ücreti" value={money(result.feeAmount)} />
        <ResultRow label="Net kâr" value={money(result.netProfit)} tone={tone} />
        <ResultRow label="Kâr marjı" value={percent(result.marginPercent)} tone={tone} />
        <ResultRow
          label="Başabaş satış fiyatı"
          value={result.breakEvenPrice === null ? "Hesaplanamaz" : money(result.breakEvenPrice)}
        />
      </dl>
      {result.isLoss && (
        <p className="mk-res-warn">Bu fiyatla satarsan zarar edersin. Satış fiyatını başabaş fiyatın üstüne çıkar ya da maliyeti düşür.</p>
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
    <div className="mk-calc">
      <form className="mk-calc-form" onSubmit={(e) => e.preventDefault()} noValidate aria-label="eBay kâr hesaplama formu">
        {FIELDS.map((f) => (
          <div key={f.key} className="mk-field">
            <label htmlFor={`profit-${f.key}`}>{f.label}</label>
            <div className="mk-field-box">
              <span className="mk-prefix" aria-hidden>{f.prefix}</span>
              <input
                id={`profit-${f.key}`}
                name={f.key}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={values[f.key]}
                onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                aria-describedby={`profit-${f.key}-hint`}
                placeholder="0,00"
              />
            </div>
            <p id={`profit-${f.key}-hint`} className="mk-hint">{f.hint}</p>
          </div>
        ))}
        <button type="button" onClick={() => setValues(INITIAL)} className="mk-reset">
          Alanları temizle
        </button>
      </form>

      <section aria-labelledby="profit-results-title" className="mk-calc-out">
        <h2 id="profit-results-title">Sonuç</h2>
        <div aria-live="polite" aria-atomic="true">
          {outcome === null && (
            <p className="mk-res-empty">Ürün maliyetini ve satış fiyatını girince sonuçlar burada görünür.</p>
          )}
          {outcome !== null && !outcome.ok && <p className="mk-res-err">{outcome.error}</p>}
          {outcome !== null && outcome.ok && <Results result={outcome.result} />}
        </div>
        <p className="mk-res-fine">
          Bu sonuç bir tahmindir; vergi, iade, kur farkı ve reklam gibi kalemleri içermez.
        </p>
      </section>
    </div>
  );
}
