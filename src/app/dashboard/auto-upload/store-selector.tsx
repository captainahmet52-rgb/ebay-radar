"use client";

// 2) Birden fazla eBay mağazası varsa seçim şeridi. Alttaki mağaza kartları seçili mağazayı kullanır.

import type { PlanAccount } from "./types";
import { storeName } from "@/lib/store-name";
import { C, segBtnStyle } from "./styles";

interface Props {
  accounts: PlanAccount[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function StoreSelector({ accounts, selectedId, onSelect }: Props) {
  if (accounts.length < 2) return null;
  return (
    <div role="group" aria-label="Mağaza seç" style={{ marginBottom: "0.75rem" }}>
      <div style={{ fontSize: "0.75rem", color: C.muted, textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: 6 }}>
        Hangi mağaza?
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {accounts.map((a) => (
          <button
            key={a.id}
            type="button"
            aria-pressed={a.id === selectedId}
            onClick={() => onSelect(a.id)}
            style={{ ...segBtnStyle(a.id === selectedId), flex: "0 1 auto", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          >
            {storeName(a)}
            {!a.isActive && " (pasif)"}
          </button>
        ))}
      </div>
    </div>
  );
}
