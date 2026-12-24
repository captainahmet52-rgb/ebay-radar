"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useEtsyData } from "@/components/etsy/shared";
import { ETSY_CUSTOM_CATEGORY } from "@/lib/etsy-catalog";
import { isSendable, MatchCard, type MatchItem } from "./match-card";

export const button = "inline-flex min-h-10 items-center justify-center rounded-xl border border-white/10 px-3 text-xs font-semibold text-stone-200 hover:border-orange-300/40 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400";
const field = "rounded-xl border border-white/10 bg-slate-900 px-3 py-2";
const SENT = ["Gönderildi", "Zaten gönderildi"];

export function useSendMatches(listingId: string) {
  const { state } = useEtsyData();
  const stores = state.kind === "ready"
    ? state.data.stores.filter((store) => store.category === ETSY_CUSTOM_CATEGORY && store.payment_status === "paid" && store.automation_active)
    : [];
  const [storeId, setStoreId] = useState("");
  const [multiplier, setMultiplier] = useState("3");
  const [selected, setSelected] = useState<string[]>([]);
  const [results, setResults] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [sendError, setSendError] = useState("");
  const [queued, setQueued] = useState(0);
  const lock = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const store = stores.find((entry) => entry.id === storeId) ?? stores[0];
  const factor = Number(multiplier);
  const validFactor = factor >= 1 && factor <= 20;
  const resultOf = (productId: string): string | undefined => results[`${store?.id}:${productId}`];
  const isSent = (productId: string) => SENT.includes(resultOf(productId) ?? "");

  const clearSelection = () => {
    setSelected([]);
    setSendError("");
    setQueued(0);
  };

  const changeStore = (id: string) => {
    setStoreId(id);
    clearSelection();
  };

  const toggle = (productId: string, checked: boolean) =>
    setSelected((old) => checked ? [...old, productId] : old.filter((id) => id !== productId));

  const send = async () => {
    if (lock.current || !store || !validFactor || !selected.length) return;
    lock.current = true;
    const ids = selected;
    let count = 0;
    setSendError("");
    setQueued(0);
    for (let index = 0; index < ids.length; index++) {
      const productId = ids[index];
      setProgress({ current: index + 1, total: ids.length });
      let message: string;
      try {
        const response = await fetch("/api/etsy/radar/matches/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ listingId, productId, storeId: store.id, multiplier: factor }),
        });
        const payload = await response.json().catch(() => ({})) as { error?: string };
        if (!alive.current) return;
        if (response.status === 201) {
          count++;
          message = "Gönderildi";
        } else if (response.status === 409 && payload.error?.includes("zaten")) {
          message = "Zaten gönderildi";
        } else if (response.status === 422 || response.status === 502) {
          message = payload.error || "Gönderilemedi";
        } else {
          setSendError(payload.error || "Gönderim başarısız.");
          break;
        }
      } catch {
        if (!alive.current) return;
        setSendError("Gönderim başarısız.");
        break;
      }
      setResults((old) => ({ ...old, [`${store.id}:${productId}`]: message }));
      toggle(productId, false);
    }
    lock.current = false;
    setProgress(null);
    setQueued(count);
  };

  return {
    stores, store, changeStore, multiplier, setMultiplier, factor, validFactor,
    selected, toggle, setSelected, clearSelection, resultOf, isSent,
    progress, sending: progress !== null, sendError, queued, send,
  };
}

export type Sender = ReturnType<typeof useSendMatches>;

export function SendToolbar({ items, sender, selectAll = true }: { items: MatchItem[]; sender: Sender; selectAll?: boolean }) {
  const { store, selected, sending, progress } = sender;
  if (!store) {
    return (
      <p>
        Göndermek için <Link className="text-orange-200 underline" href="/etsy/stores">Mağazalarım</Link> sayfasında, paketi aktif bir “Kendi Ürünlerim” mağazası gerekli.
      </p>
    );
  }
  const eligible = items.filter((item) => isSendable(item) && !item.risk && !sender.isSent(item.productId)).map((item) => item.productId);
  const riskyUnsentCount = items.filter((item) => isSendable(item) && item.risk && !sender.isSent(item.productId)).length;
  const allSelected = eligible.length > 0 && eligible.every((id) => selected.includes(id));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs">
          Mağaza
          <select value={store.id} disabled={sending} onChange={(event) => sender.changeStore(event.target.value)} className={field}>
            {sender.stores.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs">
          Fiyat kaç katı olsun?
          <input type="number" min={1} max={20} step={0.1} value={sender.multiplier} disabled={sending} onChange={(event) => sender.setMultiplier(event.target.value)} className={`w-36 ${field}`} />
        </label>
        {selectAll && (
          <button type="button" disabled={sending} onClick={() => sender.setSelected(allSelected ? [] : eligible)} className={button}>
            {allSelected ? "Seçimi kaldır" : "Tümünü seç"}
          </button>
        )}
        <button type="button" disabled={!selected.length || !sender.validFactor || sending} onClick={() => void sender.send()} className={`${button} bg-orange-400/15 text-orange-100`}>
          {progress ? `Gönderiliyor ${progress.current}/${progress.total}` : `Mağazama gönder (${selected.length})`}
        </button>
      </div>
      <p className="text-xs text-stone-400">
        {selected.length} ürün için toplam {selected.length * (store.extra_images ? 9 : 5)} görsel üretilecek.{" "}
        {items[0]?.source === "1688"
          ? "1688 fiyatı toptandır: kargo ve aracı ücreti hariç, en az adet şartı olabilir. Katsayıyı ona göre seç."
          : "AliExpress fiyatı kargosuz olabilir; katsayıyı ona göre seç."}
      </p>
      {selectAll && riskyUnsentCount > 0 && (
        <p className="text-xs text-amber-200">
          {riskyUnsentCount} riskli ürün “Tümünü seç”e alınmadı. Göndermeden önce başlık ve resimlere yine de bak.
        </p>
      )}
    </div>
  );
}

export function SendError({ sender }: { sender: Sender }) {
  return sender.sendError ? <p role="alert" className="text-sm text-red-200">{sender.sendError}</p> : null;
}

// selectable: mağaza yokken de seçim kutusu çıkar (yorum getirmek için).
export function SendCards({ items, sender, selectable = false, className = "grid grid-cols-2 gap-3 sm:grid-cols-3" }: { items: MatchItem[]; sender: Sender; selectable?: boolean; className?: string }) {
  const { store } = sender;
  return (
    <div className={className}>
      {items.map((item) => (
        <MatchCard
          key={item.productId}
          item={item}
          send={store || selectable ? {
            factor: sender.validFactor ? sender.factor : null,
            storeCurrency: store?.currency ?? "",
            checked: sender.selected.includes(item.productId),
            disabled: sender.sending || sender.isSent(item.productId),
            message: sender.resultOf(item.productId),
            onToggle: (checked) => sender.toggle(item.productId, checked),
          } : null}
        />
      ))}
    </div>
  );
}

export function SendQueued({ sender }: { sender: Sender }) {
  if (sender.queued <= 0) return null;
  return (
    <p role="status">
      {sender.queued} ürün sıraya alındı. İlerlemeyi <Link className="text-orange-200 underline" href="/etsy/fotograftan-urun">Kendi Ürünlerim</Link> sayfasında görürsün.
    </p>
  );
}

export function SendGrid({ items, sender }: { items: MatchItem[]; sender: Sender }) {
  return (
    <>
      <SendToolbar items={items} sender={sender} />
      <SendError sender={sender} />
      <SendCards items={items} sender={sender} />
      <SendQueued sender={sender} />
    </>
  );
}
