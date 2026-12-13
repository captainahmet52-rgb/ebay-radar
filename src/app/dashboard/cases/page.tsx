"use client";

import { useEffect, useState } from "react";
import useSWRInfinite from "swr/infinite";
import Link from "next/link";
import { motion } from "framer-motion";
import { AlertTriangle, Clock, ExternalLink, LifeBuoy, PackageX, Undo2, Gavel, Camera } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { fetcher } from "@/lib/fetcher";
import { cn, formatDate } from "@/lib/utils";
import { CASE_KIND_LABEL, countdownTo, type CaseKind } from "@/lib/ebay/cases-core";

type Tab = "open" | "closed";

interface CaseItem {
  id: string;
  kind: CaseKind;
  externalId: string;
  itemId: string | null;
  orderId: string | null;
  buyer: string | null;
  status: string | null;
  respondBy: string | null;
  amount: number | null;
  currency: string | null;
  openedAt: string | null;
  closedAt: string | null;
  store: string;
  marketplace: string;
  ebayUrl: string;
}

interface CasesPage {
  data: CaseItem[];
  meta: { nextCursor: string | null; openCount: number; closedCount: number };
}

const KIND_ICON: Record<CaseKind, typeof PackageX> = { inquiry: PackageX, return: Undo2, case: Gavel };
const KIND_STYLE: Record<CaseKind, string> = {
  inquiry: "bg-amber-500/15 text-amber-300",
  return: "bg-blue-500/15 text-blue-300",
  case: "bg-red-500/15 text-red-300",
};

const STATUS_TR: Record<string, string> = {
  WAITING_SELLER_RESPONSE: "Senin cevabını bekliyor",
  WAITING_BUYER_RESPONSE: "Alıcıyı bekliyor",
  OPEN: "Açık",
  PENDING: "Beklemede",
  RETURN_STARTED: "İade başladı",
  ITEM_SHIPPED: "Ürün kargoda",
  ITEM_DELIVERED: "Ürün teslim edildi",
  WAITING_DELIVERY: "Teslimat bekleniyor",
  ON_HOLD: "Askıda",
  WAITING_CS: "eBay desteği bekleniyor",
  CLOSED: "Kapandı",
};

function statusLabel(s: string | null): string {
  if (!s) return "—";
  return STATUS_TR[s] ?? s.replace(/_/g, " ").toLowerCase();
}

export default function CasesPage() {
  const [tab, setTab] = useState<Tab>("open");
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const { data, size, setSize, isLoading, isValidating, error } = useSWRInfinite<CasesPage>(
    (idx, prev) => {
      if (prev && !prev.meta.nextCursor) return null;
      return `/api/cases?tab=${tab}${idx > 0 && prev ? `&cursor=${prev.meta.nextCursor}` : ""}`;
    },
    fetcher,
    { revalidateFirstPage: true }
  );

  const items = (data ?? []).flatMap((p) => p.data);
  const hasMore = Boolean(data && data[data.length - 1]?.meta.nextCursor);
  const openCount = data?.[0]?.meta.openCount ?? 0;
  const closedCount = data?.[0]?.meta.closedCount ?? 0;
  const hasInquiry = items.some((c) => c.kind === "inquiry");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <LifeBuoy className="h-6 w-6 text-violet-400" /> Talepler (Cases)
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          &quot;Ürün gelmedi&quot; vakaları, iade talepleri ve eBay&apos;e taşınan vakalar. Her 30 dakikada güncellenir; yeni talep
          Telegram&apos;a düşer.
        </p>
      </div>

      <Card className="p-4 flex items-start gap-2 text-xs text-slate-300 border-amber-500/20">
        <AlertTriangle className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
        <span>
          <span className="font-semibold text-white">Süre dolarsa kararı eBay verir ve parayı mağazadan iade eder.</span>{" "}
          Kırmızı geri sayım 24 saatten az kaldığını gösterir. Bu sayfa salt okunurdur; cevabı eBay&apos;de açıp ver.
        </span>
      </Card>

      <div className="grid grid-cols-2 sm:flex gap-2">
        {(["open", "closed"] as const).map((t) => (
          <button
            key={t}
            onClick={() => {
              setTab(t);
              setSize(1);
            }}
            className={cn(
              "px-4 py-2.5 sm:py-2 rounded-xl text-sm font-medium border transition-colors",
              tab === t
                ? "bg-violet-600/20 border-violet-500/40 text-violet-200"
                : "border-slate-700/50 text-slate-400 hover:text-white hover:bg-white/5"
            )}
          >
            {t === "open" ? `Açık (${openCount})` : `Kapalı (${closedCount})`}
          </button>
        ))}
      </div>

      {tab === "open" && hasInquiry && (
        <Card className="p-3 flex items-center gap-2 text-xs text-slate-400">
          <Camera className="h-4 w-4 text-violet-400 flex-shrink-0" />
          <span>
            &quot;Ürün gelmedi&quot; vakalarında Amazon teslim fotoğrafı varsa otomatik gönderilir. Durumu{" "}
            <Link href="/dashboard/orders" className="text-violet-400 hover:underline">
              Siparişler
            </Link>{" "}
            sayfasında görebilirsin.
          </span>
        </Card>
      )}

      {error ? (
        <Card className="p-6 text-sm text-red-300">Talepler yüklenemedi. Sayfayı yenile.</Card>
      ) : isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="shimmer h-24 rounded-2xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card className="p-6 sm:p-10 text-center">
          <LifeBuoy className="h-10 w-10 text-slate-600 mx-auto mb-3" />
          <p className="text-slate-300 font-medium">{tab === "open" ? "Açık talep yok" : "Kapalı talep yok"}</p>
          <p className="text-sm text-slate-500 mt-1">
            {tab === "open" ? "Harika — şu an cevap bekleyen bir alıcı talebi görünmüyor." : "Kapanan talepler burada listelenir."}
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map((c) => (
            <CaseCard key={c.id} item={c} now={now} />
          ))}
          {hasMore && (
            <div className="text-center pt-2">
              <Button variant="ghost" onClick={() => setSize(size + 1)} loading={isValidating}>
                Daha fazla yükle
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CaseCard({ item: c, now }: { item: CaseItem; now: Date }) {
  const Icon = KIND_ICON[c.kind];
  const cd = c.closedAt ? null : countdownTo(c.respondBy ? new Date(c.respondBy) : null, now);
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <Card className={cn("p-4", cd?.urgent && "border-red-500/40")}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn("inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full", KIND_STYLE[c.kind])}>
                <Icon className="h-3 w-3" /> {CASE_KIND_LABEL[c.kind]}
              </span>
              <span className="text-xs text-slate-400">{statusLabel(c.status)}</span>
              <span className="text-xs text-slate-500">· {c.store}</span>
            </div>
            <p className="text-sm text-white">
              Ürün <span className="font-mono text-slate-300 break-all">{c.itemId ?? "?"}</span>
              {c.orderId && (
                <>
                  {" "}
                  · Sipariş <span className="font-mono text-slate-300">{c.orderId}</span>
                </>
              )}
            </p>
            <p className="text-xs text-slate-400">
              Alıcı: <span className="text-slate-300">{c.buyer ?? "?"}</span>
              {c.amount != null && (
                <>
                  {" "}
                  · Tutar: <span className="text-slate-300">{c.amount.toFixed(2)} {c.currency ?? ""}</span>
                </>
              )}
              {c.openedAt && <> · Açıldı: {formatDate(c.openedAt)}</>}
              {c.closedAt && <> · Kapandı: {formatDate(c.closedAt)}</>}
            </p>
          </div>
          <div className="flex flex-row flex-wrap items-center gap-2 w-full sm:w-auto sm:flex-col sm:items-end">
            {cd && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full",
                  cd.urgent ? "bg-red-500/15 text-red-300" : "bg-slate-700/40 text-slate-300"
                )}
              >
                <Clock className="h-3 w-3" /> {cd.expired ? cd.label : `Kalan: ${cd.label}`}
              </span>
            )}
            <a href={c.ebayUrl} target="_blank" rel="noopener noreferrer">
              <Button size="sm" variant="ghost" className="min-h-10 sm:min-h-0">
                <ExternalLink className="h-3.5 w-3.5" /> eBay&apos;de aç
              </Button>
            </a>
          </div>
        </div>
      </Card>
    </motion.div>
  );
}
