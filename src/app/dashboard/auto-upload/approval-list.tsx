"use client";

// Onay bekleyen ilanlar (onay modu "Önce ben onaylayayım"): worker hazırlar, satıcı onaylar/reddeder.
// Onay → mevcut yayın hattı (eBay'e gider). Ret → ilan kapanır, ürün havuza döner. İstek başına en çok 200.

import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { CheckCheck, Inbox, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MAX_APPROVAL_BATCH } from "@/lib/ebay/upload-strategy";

interface Item {
  id: string;
  ebayAccountId: string;
  asin: string;
  title: string | null;
  imageUrl: string | null;
  cost: number | null;
  ebayPrice: number | null;
}

interface Page {
  items: Item[];
  nextCursor: string | null;
  countsByAccount: Record<string, number>;
  total: number;
}

const money = (n: number | null) => (n === null ? "—" : `$${n.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`);

export function ApprovalList() {
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async (after: string | null) => {
    const qs = new URLSearchParams({ take: "50" });
    if (after) qs.set("cursor", after);
    const res = await fetch(`/api/auto-upload/approvals?${qs}`);
    if (!res.ok) return;
    const { data } = (await res.json()) as { data: Page };
    setItems((prev) => (after ? [...prev, ...data.items] : data.items));
    setCursor(data.nextCursor);
    setTotal(data.total);
  }, []);

  useEffect(() => {
    load(null);
  }, [load]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_APPROVAL_BATCH) next.add(id);
      return next;
    });
  }

  function selectPage() {
    setSelected(new Set(items.slice(0, MAX_APPROVAL_BATCH).map((i) => i.id)));
  }

  async function act(action: "approve" | "reject") {
    if (selected.size === 0) return;
    if (action === "reject" && !confirm(`${selected.size} ilan reddedilsin mi? Ürünler havuza döner.`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/auto-upload/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ids: [...selected] }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "İşlem başarısız");
      const blocked = (j.blocked as { reason: string; count: number }[] | undefined) ?? [];
      const parts = [action === "approve" ? `${j.approved} ilan onaylandı` : `${j.rejected} ilan reddedildi`];
      for (const b of blocked) parts.push(`${b.count} ilan bekliyor: ${b.reason}`);
      setMsg(parts.join(" · "));
      setSelected(new Set());
      await load(null);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "İşlem başarısız");
    } finally {
      setBusy(false);
    }
  }

  if (total === 0 && items.length === 0) return null;

  // Varsayılan kapalı: "N ilan onay bekliyor" düğmesi listeyi açar/kapatır.
  const openButton = (
    <button
      type="button"
      aria-expanded={open}
      aria-controls="approval-list-body"
      onClick={() => setOpen((v) => !v)}
      className="w-full sm:w-auto min-h-10 rounded-lg border border-violet-500/50 bg-violet-500/10 px-3 py-2 text-sm font-semibold text-violet-100 hover:bg-violet-500/20"
    >
      {total} ilan onay bekliyor {open ? "▴" : "▾"}
    </button>
  );
  if (!open) return <div className="mt-3">{openButton}</div>;

  return (
    <motion.div id="approval-list-body" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mt-3 space-y-2">
      {openButton}
      <Card variant="glow" className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h6 className="text-sm font-bold text-white flex items-center gap-2">
            <Inbox className="h-4 w-4 text-violet-400" /> Onay bekleyen ilanlar
            <span className="rounded-full bg-violet-500/20 px-2 py-0.5 text-xs text-violet-200">{total}</span>
          </h6>
          <div className="flex flex-wrap items-center gap-2">
            <button className="text-xs text-violet-300 hover:text-violet-200" onClick={selectPage}>
              İlk {Math.min(MAX_APPROVAL_BATCH, items.length)} tanesini seç
            </button>
            <Button size="sm" className="min-h-10 sm:min-h-0" onClick={() => act("approve")} loading={busy} disabled={busy || selected.size === 0}>
              <CheckCheck className="h-3.5 w-3.5" /> Onayla ({selected.size})
            </Button>
            <Button size="sm" variant="ghost" className="min-h-10 sm:min-h-0" onClick={() => act("reject")} disabled={busy || selected.size === 0}>
              <X className="h-3.5 w-3.5" /> Reddet
            </Button>
          </div>
        </div>
        <p className="text-xs text-slate-400">
          Tek seferde en fazla {MAX_APPROVAL_BATCH} ilan işlenir. Onaylananlar eBay&apos;e yayın sırasına girer; reddedilenler kapanır.
        </p>
        {msg && <p className="text-xs text-slate-200">{msg}</p>}

        <div className="max-h-96 overflow-y-auto divide-y divide-slate-800/60">
          {items.map((i) => (
            <label key={i.id} className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1 py-2 cursor-pointer hover:bg-slate-800/20">
              <input type="checkbox" className="accent-violet-500" checked={selected.has(i.id)} onChange={() => toggle(i.id)} />
              {i.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={i.imageUrl} alt="" className="h-10 w-10 rounded-lg object-cover bg-slate-700" />
              ) : (
                <div className="h-10 w-10 rounded-lg bg-slate-700/50" />
              )}
              <div className="min-w-0 flex-1 basis-[calc(100%-6.5rem)] sm:basis-0">
                <p className="text-sm text-slate-100 truncate">{i.title ?? "Başlık yok"}</p>
                <p className="text-xs text-slate-400 font-mono">{i.asin}</p>
              </div>
              <div className="text-xs shrink-0 w-full sm:w-auto flex gap-3 sm:block pl-[4.5rem] sm:pl-0 sm:text-right">
                <p className="text-slate-400">Maliyet {money(i.cost)}</p>
                <p className="text-emerald-400 font-medium">eBay {money(i.ebayPrice)}</p>
              </div>
            </label>
          ))}
        </div>
        {cursor && (
          <Button size="sm" variant="ghost" onClick={() => load(cursor)}>
            Daha fazla göster
          </Button>
        )}
      </Card>
    </motion.div>
  );
}
