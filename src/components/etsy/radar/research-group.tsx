"use client";

import type { RadarMatchItem, ResearchPhrase } from "@/types/etsy-radar";
import { isSendable } from "./match-card";
import { button, SendCards, type Sender } from "./match-send";

interface GroupProps {
  phrase: ResearchPhrase;
  items: RadarMatchItem[];
  hasUnfiltered: boolean;
  first: boolean;
  lang?: string;
  sender: Sender;
  retrying: boolean;
  onRetry: () => void;
}

export function ResearchGroup({ phrase, items, hasUnfiltered, first, lang, sender, retrying, onRetry }: GroupProps) {
  const ids = items.filter((item) => isSendable(item) && !item.risk && !item.sent).map((item) => item.productId);
  const allSelected = ids.length > 0 && ids.every((id) => sender.selected.includes(id));
  const toggleGroup = () => sender.setSelected((old) =>
    allSelected ? old.filter((id) => !ids.includes(id)) : [...new Set([...old, ...ids])]);
  return (
    <section id={`phrase-${phrase.id}`} className="scroll-mt-56 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-semibold text-stone-100">
          <span lang={lang}>{phrase.query}</span>
          {phrase.label && <span className="font-normal text-stone-400">{phrase.label}</span>}
          {first && <span className="rounded-full bg-orange-400/20 px-2 py-0.5 text-[10px] text-orange-100">Senin araman</span>}
          <span className="text-xs font-normal text-stone-500">{items.length} ürün</span>
        </h3>
        {items.length > 0 && (
          <button type="button" disabled={sender.sending || !ids.length} onClick={toggleGroup} className={button}>
            {allSelected ? "Seçimi kaldır" : `Tümünü seç (${ids.length})`}
          </button>
        )}
      </div>
      {phrase.status === "failed" && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-red-200">Bu arama açılmadı, tekrar dene</p>
          <button type="button" disabled={retrying} onClick={onRetry} className={button}>Tekrar dene</button>
        </div>
      )}
      {items.length > 0
        ? <SendCards items={items} sender={sender} selectable className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" />
        : phrase.status === "pending" ? <p className="text-sm text-stone-400">Sırada…</p>
        : phrase.status === "done" && <p className="text-sm text-stone-400">{hasUnfiltered ? "Bu süzgeçte ürün yok" : "Yeni ürün çıkmadı"}</p>}
    </section>
  );
}
