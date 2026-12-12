"use client";

// Bugün → selamlama, durum kutusu (görevlere göre hava), bekleyen sipariş uyarısı, Telegram satırı.
import { useState } from "react";
import Link from "next/link";
import { CloudLightning, Loader2, Send, Waves, Wind } from "lucide-react";
import { cn } from "@/lib/utils";
import { greetingFor, istanbulHour } from "@/lib/kaptan/day";
import { weatherFromCounts } from "@/lib/kaptan/tasks-measure";
import { CARD } from "./ui";
import type { TodayStatus } from "./today-types";

const WEATHER_STYLE = {
  calm: { icon: Waves, box: "border-emerald-500/30 bg-emerald-500/10", icn: "text-emerald-300" },
  windy: { icon: Wind, box: "border-amber-500/30 bg-amber-500/10", icn: "text-amber-300" },
  storm: { icon: CloudLightning, box: "border-rose-500/40 bg-rose-500/10", icn: "text-rose-300" },
} as const;

function TelegramRow({ connected }: { connected: boolean }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function test() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/kaptan/telegram-test", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      setMsg(r.ok ? { ok: true, text: "Gönderildi — Telegram'ına bak" } : { ok: false, text: j.error || "Gönderilemedi" });
    } catch {
      setMsg({ ok: false, text: "Bağlantı hatası" });
    } finally {
      setBusy(false);
    }
  }

  if (!connected) {
    return (
      <div className={cn(CARD, "!py-3 flex flex-wrap items-center gap-3 border-amber-500/30")}>
        <Send className="w-4 h-4 text-amber-300 shrink-0" />
        <p className="text-sm text-slate-300 flex-1 min-w-0">Telegram bağlı değil — acil işler ve sabah/akşam hatırlatmaları gelmez.</p>
        <Link href="/dashboard/settings" className="text-xs font-bold text-cyan-300 hover:text-white">
          Ayarlar → Bildirimler
        </Link>
      </div>
    );
  }
  return (
    <div className={cn(CARD, "!py-3 flex flex-wrap items-center gap-3")}>
      <Send className="w-4 h-4 text-emerald-300 shrink-0" />
      <p className="text-sm text-slate-300 flex-1 min-w-0">✅ Telegram bağlı — sabah 09:00 rapor, akşam 19:00 kontrol, acil işler anında.</p>
      {msg && <span className={cn("text-xs", msg.ok ? "text-emerald-300" : "text-rose-300")}>{msg.text}</span>}
      <button
        type="button"
        disabled={busy}
        onClick={() => void test()}
        className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-50"
      >
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Dene
      </button>
    </div>
  );
}

export function TodayHero({ status }: { status: TodayStatus }) {
  const hour = istanbulHour(new Date());
  const w = weatherFromCounts(status.tasks.open, status.tasks.urgent);
  const style = WEATHER_STYLE[w.key];
  const Icon = style.icon;

  return (
    <div className="space-y-3">
      <h2 className="text-2xl font-black">
        {greetingFor(hour)}, {status.firstName} 👋
      </h2>

      <div className={cn("rounded-2xl border p-5 flex items-center gap-4", style.box)}>
        <Icon className={cn("w-10 h-10 shrink-0", style.icn)} />
        <div>
          <p className="text-xl font-black">{w.title}</p>
          <p className="text-sm text-slate-300">{w.text}</p>
        </div>
      </div>

      {status.counts.attention > 0 && (
        <Link
          href="/dashboard/kaptan/siparisler"
          className="block rounded-xl border border-rose-500/50 bg-rose-600/15 px-4 py-3 hover:bg-rose-600/25 transition"
        >
          <p className="text-sm font-bold text-rose-100">
            🚨 {status.counts.attention} sipariş elle verilmeyi bekliyor — Amazon eBay Siparişleri&apos;ne git →
          </p>
        </Link>
      )}

      <TelegramRow connected={status.telegramConnected} />
    </div>
  );
}
