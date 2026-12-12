"use client";

// "+ Numara ekle": elle numara (kaynak: manual). Aynı telefon varsa sunucu "Bu numara zaten kayıtlı" der.
import { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { MARKET_LABEL, normalizePhone, type LeadMarket } from "@/lib/kaptan/sales-core";
import { BTN_GHOST, BTN_PRIMARY, CARD, INPUT, postJson } from "./shared";

const MARKETS: LeadMarket[] = ["etsy", "ebay", "amazon", "shopify", "general"];

export function AddLead({ onAdded }: { onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [market, setMarket] = useState<LeadMarket>("general");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    if (!name.trim()) return setErr("İsim yaz");
    if (!normalizePhone(phone)) return setErr("Telefon 10-15 haneli olmalı (ülke koduyla)");
    setBusy(true);
    setErr(null);
    try {
      await postJson("/api/kaptan/sales/leads", { name, phone, email, market, note });
      setName("");
      setPhone("");
      setEmail("");
      setNote("");
      setMarket("general");
      setOpen(false);
      onAdded();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Eklenemedi");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className={BTN_GHOST}>
        <Plus className="w-4 h-4" /> Numara ekle
      </button>
    );
  }
  return (
    <div className={cn(CARD, "p-4 space-y-3")}>
      <p className="text-sm font-bold">Yeni numara ekle</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="İsim" className={INPUT} maxLength={120} />
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Telefon (905551234567)" className={cn(INPUT, "font-mono")} inputMode="tel" />
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="E-posta (isteğe bağlı)" className={INPUT} inputMode="email" />
        <select value={market} onChange={(e) => setMarket(e.target.value as LeadMarket)} className={INPUT}>
          {MARKETS.map((m) => (
            <option key={m} value={m}>
              {MARKET_LABEL[m]}
            </option>
          ))}
        </select>
      </div>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} placeholder="Not — müşteri ne istiyor? (isteğe bağlı)" className={cn(INPUT, "w-full resize-none")} />
      {err && <p className="text-sm text-rose-300">{err}</p>}
      <div className="flex gap-2">
        <button onClick={() => void submit()} disabled={busy} className={BTN_PRIMARY}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Ekle
        </button>
        <button onClick={() => setOpen(false)} className={BTN_GHOST}>
          Vazgeç
        </button>
      </div>
    </div>
  );
}
