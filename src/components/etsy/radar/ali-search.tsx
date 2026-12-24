"use client";

import { useState } from "react";
import { CHINA_CATALOG, chinaSearchKey } from "@/lib/etsy/china-catalog";
import { MatchResults } from "./match-panel";

const buttonClass = (active: boolean) =>
  `rounded-xl border px-3 py-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400 ${active ? "border-orange-400/50 bg-orange-400/10 text-orange-200" : "border-white/10 bg-white/[0.025] text-stone-300"}`;

export function AliSearch() {
  const [category, setCategory] = useState(CHINA_CATALOG[0]?.name ?? "");
  const [listingId, setListingId] = useState<string | null>(null);
  const selected = CHINA_CATALOG.find((item) => item.name === category);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Kategori">
        {CHINA_CATALOG.map((item) => (
          <button
            key={item.name}
            type="button"
            aria-pressed={category === item.name}
            onClick={() => { setCategory(item.name); setListingId(null); }}
            className={buttonClass(category === item.name)}
          >
            {item.name}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Ürün türü">
        {selected?.searches.map((search) => {
          const key = chinaSearchKey(search.query);
          return (
            <button key={search.query} type="button" aria-pressed={listingId === key} onClick={() => setListingId(key)} className={buttonClass(listingId === key)}>
              {search.name}
            </button>
          );
        })}
      </div>
      {listingId ? <MatchResults listingId={listingId} /> : <p className="text-sm text-stone-400">Bir ürün türü seç</p>}
    </div>
  );
}
