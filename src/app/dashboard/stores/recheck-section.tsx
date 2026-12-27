"use client";

// Mağaza kartı: "Yeniden kontrol et" — ilanlar, eBay limiti, Store paketi (her biri günde 1 kez).
import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

type Kind = "listings" | "limits" | "store";
interface Note {
  tone: "busy" | "done" | "error";
  text: string;
}
const POLL_MS = 5000;

const ROWS: Array<{ kind: Kind; title: string; detail: string; button: string }> = [
  {
    kind: "listings",
    title: "İlanlar",
    detail: "eBay'de sildiğin ya da eBay'in kaldırdığı ilanlar burada da kapanır. İlan sayın ve paket hakkın gerçek sayıdan hesaplanır.",
    button: "İlanlarımı yeniden kontrol et",
  },
  {
    kind: "limits",
    title: "eBay limiti",
    detail: "eBay limitini yükselttiyse hemen okunur. Limit yüzünden duran yükleme kendiliğinden başlar.",
    button: "eBay limitimi yeniden kontrol et",
  },
  {
    kind: "store",
    title: "Store paketi",
    detail: "eBay mağaza paketin ve bu ayki ücretsiz ilan hakkın yeniden okunur.",
    button: "Store paketimi yeniden kontrol et",
  },
];

const toneCls = { busy: "text-slate-400", done: "text-emerald-300", error: "text-amber-300" } as const;

export function RecheckSection({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [notes, setNotes] = useState<Partial<Record<Kind, Note>>>({});
  const setNote = useCallback((kind: Kind, note: Note) => setNotes((n) => ({ ...n, [kind]: note })), []);
  const url = `/api/ebay/accounts/${id}/recheck`;

  const loadListings = useCallback(async () => {
    const res = await fetch(url).catch(() => null);
    if (!res?.ok) return;
    const { listings } = await res.json();
    if (listings.state === "none") return;
    const tone = listings.state === "running" ? "busy" : listings.state === "done" ? "done" : "error";
    setNote("listings", { tone, text: listings.message ?? "" });
  }, [url, setNote]);

  useEffect(() => {
    loadListings();
  }, [loadListings]);

  const running = notes.listings?.tone === "busy";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(loadListings, POLL_MS);
    return () => {
      clearInterval(t);
      // İş bitince mağaza sayıları tazelensin
      onChanged();
    };
  }, [running, loadListings]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(kind: Kind) {
    setNote(kind, { tone: "busy", text: "Kontrol ediliyor…" });
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Kontrol başarısız");
      // İlan kontrolü arka planda sürer; sonucu GET söyler
      if (kind === "listings") return loadListings();
      setNote(kind, { tone: "done", text: j.message });
      onChanged();
    } catch (e) {
      setNote(kind, { tone: "error", text: e instanceof Error ? e.message : "Kontrol başarısız" });
    }
  }

  return (
    <div className="rounded-xl bg-slate-800/40 border border-slate-700/40 p-3 space-y-3">
      <p className="text-sm font-semibold text-white flex items-center gap-1.5">
        <RefreshCw className="h-4 w-4 text-violet-400" /> Yeniden kontrol et
      </p>
      {ROWS.map((r) => (
        <div key={r.kind} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-200">{r.title}</p>
            <p className="text-[11px] text-slate-400">{r.detail}</p>
            <p aria-live="polite" className={`text-xs ${toneCls[notes[r.kind]?.tone ?? "busy"]}`}>
              {notes[r.kind]?.text}
            </p>
          </div>
          <Button size="sm" variant="ghost" className="min-h-10 w-full flex-shrink-0 sm:w-auto" loading={notes[r.kind]?.tone === "busy"} onClick={() => run(r.kind)}>
            {r.button}
          </Button>
        </div>
      ))}
      <p className="text-[11px] text-slate-500">Her biri mağaza başına günde bir kez.</p>
    </div>
  );
}
