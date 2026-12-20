"use client";

// Kaptan Paneli → Amazon eBay Siparişleri: kurallar + bot durumu + sipariş listesi.
// Para / satıcı bilgisi yok (yalnız admin'e bu ay farkı ve bekleyen tahsilat özeti).
import { useCallback, useEffect, useState } from "react";
import { Bot, Clock3, Eye, Hand, Loader2, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { OrdersTab } from "../orders-tab";
import { CARD, notifyKaptanRefresh } from "../_components/ui";

interface Status {
  role: "admin" | "operator";
  counts: { attention: number; queue: number; placedToday: number; placing: number };
  bots: Record<"US" | "UK", { lastSeenAt: string | null; online: boolean; busy: boolean; version: string | null }>;
  absorbed: { totalUsd: number; orders: number } | null;
  chargeDue: { totalUsd: number; orders: number } | null;
}

const REFRESH_MS = 60_000;

const RULES = [
  { icon: Eye, title: "Günde 2 kez bak", text: "Sabah ve akşam \"Elle bakılacak\" listesine gir. Botun veremediği siparişler orada bekler." },
  { icon: Clock3, title: "24 saat içinde geç", text: "Sipariş 24 saati geçerse mağazanın puanı düşer (geç gönderim). Kırmızı \"24 saat geçti\" etiketlileri önce ver." },
  {
    icon: ShieldCheck,
    title: "Her gün botu kontrol et",
    text: "Aşağıdaki \"Sipariş botu US\" ve \"UK\" kutuları yeşil (Hazır / Çalışıyor) olmalı. Kapalıysa VDS'e bağlanıp Chrome'u aç. Bot \"Siparişlerim\"i 2 saatte bir kendisi tarar — elle taramana gerek yok.",
  },
  { icon: Hand, title: "Tek tek geç", text: "Her siparişte önce \"Ben veriyorum\"a bas, adresi kopyala, siparişi ver; Amazon sipariş no ve ödeme toplamını yaz. İki sipariş karışmasın." },
];

function Stat({ label, value, tone }: { label: string; value: string; tone?: "bad" | "ok" }) {
  return (
    <div className={CARD + " !py-3"}>
      <p className="text-xs text-slate-400">{label}</p>
      <p className={cn("text-lg font-bold mt-0.5", tone === "bad" && "text-rose-300", tone === "ok" && "text-emerald-300")}>{value}</p>
    </div>
  );
}

export default function SiparislerPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/kaptan/status", { cache: "no-store" });
      if (!r.ok) throw new Error("Durum alınamadı");
      setStatus(await r.json());
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Durum alınamadı");
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {RULES.map((r) => (
          <div key={r.title} className={cn(CARD, "space-y-1.5")}>
            <p className="text-sm font-bold inline-flex items-center gap-2">
              <r.icon className="w-4 h-4 text-cyan-300" /> {r.title}
            </p>
            <p className="text-xs text-slate-400 leading-relaxed">{r.text}</p>
          </div>
        ))}
      </div>

      {err && !status && <p className="text-sm text-rose-300">{err}</p>}
      {!status && !err && (
        <p className="text-sm text-slate-400 inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
        </p>
      )}
      {status && (
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
          {(["US", "UK"] as const).map((market) => {
            const bot = status.bots?.[market];
            const lastSeen = bot?.lastSeenAt ? new Date(bot.lastSeenAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) : null;
            return (
              <div key={market} className={CARD + " !py-3"}>
                <p className="text-xs text-slate-400 inline-flex items-center gap-1.5">
                  <Bot className="w-3.5 h-3.5" /> Sipariş botu {market}
                </p>
                <p className={cn("text-lg font-bold mt-0.5 inline-flex items-center gap-2", bot?.online ? "text-emerald-300" : "text-rose-300")}>
                  <span className={cn("w-2 h-2 rounded-full", bot?.online ? "bg-emerald-400" : "bg-rose-400")} />
                  {bot?.online ? (bot.busy ? "Çalışıyor" : "Hazır") : "Kapalı"}
                </p>
                {lastSeen && <p className="text-[11px] text-slate-500">son sinyal {lastSeen}</p>}
              </div>
            );
          })}
          <Stat label="Elle bakılacak" value={String(status.counts.attention)} tone={status.counts.attention > 0 ? "bad" : "ok"} />
          <Stat label="Sırada" value={String(status.counts.queue)} />
          <Stat label="Son 24 saatte verilen" value={String(status.counts.placedToday)} tone="ok" />
        </div>
      )}

      {status?.absorbed && (
        <p className="text-sm text-slate-300 rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-3">
          Bu ay <b>stok kontrol hatası farkı</b> (Lean&apos;in ödediği): <b>${status.absorbed.totalUsd.toFixed(2)}</b> · {status.absorbed.orders} sipariş
          <span className="text-slate-500"> — yalnız sen görürsün</span>
        </p>
      )}
      {status?.chargeDue && status.chargeDue.orders > 0 && (
        <p className="text-sm text-slate-300 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
          Verilmiş ama <b>bakiye yetmediği için çekilemeyen</b> tutar: <b>${status.chargeDue.totalUsd.toFixed(2)}</b> · {status.chargeDue.orders} sipariş
          <span className="text-slate-500"> — satıcı bakiye yükleyince otomatik çekilir · yalnız sen görürsün</span>
        </p>
      )}

      <OrdersTab
        onChanged={() => {
          void load();
          notifyKaptanRefresh();
        }}
      />
    </div>
  );
}
