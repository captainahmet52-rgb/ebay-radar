"use client";

import { useState } from "react";
import { Card } from "@/components/ui/card";
import { extractPairs } from "@/lib/asin-csv";
import { chunk } from "@/lib/batch";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const PART = 100; // parça başına satır (sunucu üst sınırı 500)

const zero = { eslesen: 0, zatenVar: 0, farkli: 0, bulunamadi: 0, gecersiz: 0, acilamadi: 0 };

export function CsvMatchCard({ ebayAccountId, onDone }: { ebayAccountId: string; onDone: () => void }) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<typeof zero | null>(null);
  const [error, setError] = useState("");
  const busy = progress !== null;

  async function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setResult(null);
    if (/\.xlsx?$/i.test(file.name)) return setError("Excel dosyası okunamıyor. Excel'de Farklı Kaydet → CSV yap.");
    if (file.size > MAX_FILE_BYTES) return setError("Dosya en çok 2 MB olabilir.");

    const { pairs, invalid } = extractPairs(await file.text());
    const total = { ...zero, gecersiz: invalid };
    if (pairs.length === 0) return setError("Dosyada ilan no + ASIN satırı bulunamadı.");
    try {
      let done = 0;
      setProgress({ done, total: pairs.length });
      for (const part of chunk(pairs, PART)) {
        const csv = ["item id;asin", ...part.map((p) => `${p.itemId};${p.asin}`)].join("\n");
        const res = await fetch("/api/ebay/imported-listings/csv", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ebayAccountId, csv }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error ?? "İşlem yarıda kaldı.");
        for (const key of Object.keys(zero) as (keyof typeof zero)[]) total[key] += j.data[key];
        if (j.data.hata) setError(j.data.hata);
        done += part.length;
        setProgress({ done, total: pairs.length });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "İşlem yarıda kaldı.");
    } finally {
      setResult(total);
      setProgress(null);
      onDone();
    }
  }

  return (
    <Card className="p-4 space-y-2">
      <p className="text-sm font-medium text-white">İlan no + ASIN dosyasıyla eşleştir</p>
      <p className="text-xs text-slate-400">
        Amazon kodu olmayan ilanlar için. Sütunlar: eBay ilan no, ASIN (.csv, en çok 2 MB). Önce ilanları içe aktar.
      </p>
      <input
        type="file"
        accept=".csv,.txt,.xlsx"
        aria-label="İlan no ve ASIN dosyası"
        disabled={busy}
        onChange={pickFile}
        className="block w-full min-w-0 text-xs text-slate-400 file:mr-3 file:rounded-lg file:border-0 file:bg-violet-600 file:px-3 file:py-2 file:text-white"
      />
      <div aria-live="polite" className="space-y-1 text-xs">
        {progress && <p className="text-violet-400">İşleniyor: {progress.done} / {progress.total}</p>}
        {result && (
          <p className="text-slate-300 break-words">
            Eşleşen: {result.eslesen} · Zaten vardı: {result.zatenVar} · Farklı ASIN: {result.farkli} · Bulunamadı: {result.bulunamadi} · Geçersiz: {result.gecersiz}
            {result.acilamadi > 0 && ` · Takip açılamadı: ${result.acilamadi} (İncelenecek'te bekliyor)`}
          </p>
        )}
        {error && <p className="text-red-400">{error}</p>}
      </div>
    </Card>
  );
}
