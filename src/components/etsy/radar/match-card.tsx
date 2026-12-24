import Image from "next/image";
import { Package } from "lucide-react";
import type { RadarMatch } from "@/types/etsy-radar";

export type MatchItem = NonNullable<RadarMatch>["items"][number];

export const isSendable = (item: MatchItem) => Boolean(item.imageUrl && item.price !== null && item.currency);

const money = (value: number) => value.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type CardSend = {
  factor: number | null;
  storeCurrency: string;
  checked: boolean;
  disabled: boolean;
  message?: string;
  onToggle: (checked: boolean) => void;
};

export function MatchCard({ item, send }: { item: MatchItem; send: CardSend | null }) {
  const sendable = isSendable(item);
  return (
    <article className="min-w-0 overflow-hidden rounded-2xl border border-white/[0.08] bg-slate-900">
      <div className="relative aspect-square bg-white/[0.04]">
        {item.imageUrl
          ? <Image src={item.imageUrl} alt={item.title} fill sizes="(max-width: 640px) 50vw, 240px" unoptimized className="object-cover" />
          : <div className="flex h-full items-center justify-center"><Package className="h-9 w-9 text-stone-600" /></div>}
      </div>
      <div className="p-3">
        <h3 title={item.title} className="line-clamp-2 min-h-10 text-xs font-semibold leading-5 text-stone-100">{item.title}</h3>
        <p className="mt-2 text-sm font-bold text-orange-200">
          {item.price === null ? "—" : `${money(item.price)} ${item.currency ?? ""}`}
        </p>
        {item.risk && <p className="text-xs text-amber-200">⚠ {item.risk}</p>}
        {send && sendable && item.price !== null && send.factor !== null && (
          <p className="text-xs text-stone-300">
            Satış: {money(item.price * send.factor)} {item.currency} {item.currency !== send.storeCurrency && "(mağaza parasına çevrilir)"}
          </p>
        )}
        {!sendable && <p className="text-xs text-amber-200">Fiyatı veya fotoğrafı okunamadı</p>}
        {send && sendable && (
          <label className="mt-2 flex items-center gap-2 text-xs text-stone-300">
            <input
              type="checkbox"
              aria-label={`${item.title} seç${item.risk ? " (riskli)" : ""}`}
              checked={send.checked}
              disabled={send.disabled}
              onChange={(event) => send.onToggle(event.target.checked)}
            />
            {send.message || "Gönderim için seç"}
          </label>
        )}
        <p className="mt-1 min-h-4 text-[10px] text-stone-400">
          {item.soldCount !== null && `${item.soldCount.toLocaleString("tr-TR")} satıldı`}
        </p>
        <a
          href={`https://www.aliexpress.com/item/${encodeURIComponent(item.productId)}.html`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 block text-center text-[11px] font-semibold text-stone-300 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400"
        >
          AliExpress&apos;te aç
        </a>
      </div>
    </article>
  );
}
