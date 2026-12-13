"use client";

// Partner → Bildirimler: Telegram bağlantısı + hangi bildirimler gelsin.
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, Send, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { PARTNER_PREF_KEYS, isPrefEnabled, type PartnerPrefKey } from "@/lib/partner/notify-pref";
import { CARD, GHOST_BTN, GRADIENT_BTN, INPUT } from "../_components/ui";
import { errText, requestJson } from "../_components/client";

interface TelegramInfo {
  telegramChatId: string;
  telegramBotReady: boolean;
  telegramBotUsername: string | null;
}

const PREF_TEXT: Record<PartnerPrefKey, { title: string; hint: string }> = {
  newCustomer: { title: "Yeni müşteri", hint: "Linkinden biri kayıt olunca" },
  commission: { title: "Komisyon", hint: "Müşterin ödeme yapıp komisyon yazılınca" },
  payout: { title: "Ödeme (hakediş)", hint: "Komisyonun hesabına gönderilince" },
  reminder: { title: "Hatırlatmalar", hint: "Takvimde kurduğun alarmlar" },
  coach: { title: "Akşam koç raporu", hint: "Her akşam 20:00'de günün özeti" },
};

type Prefs = Record<PartnerPrefKey, boolean>;

function allOn(raw: unknown): Prefs {
  return Object.fromEntries(PARTNER_PREF_KEYS.map((k) => [k, isPrefEnabled(raw, k)])) as Prefs;
}

function TelegramCard({ info, onSaved }: { info: TelegramInfo; onSaved: () => void }) {
  const [chatId, setChatId] = useState(info.telegramChatId);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const connected = Boolean(info.telegramChatId);

  async function run(kind: "save" | "test") {
    setBusy(kind);
    setMsg(null);
    try {
      if (kind === "save") {
        await requestJson("/api/settings/notifications", "PUT", { telegramChatId: chatId.trim() });
        onSaved();
        setMsg({ text: "Kaydedildi", ok: true });
      } else {
        await requestJson("/api/partner/telegram-test", "POST");
        setMsg({ text: "Deneme mesajı gönderildi — Telegram'a bak", ok: true });
      }
    } catch (e) {
      setMsg({ text: errText(e), ok: false });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className={cn(CARD, "space-y-3")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-black uppercase tracking-wide text-slate-300">Telegram bağlantısı</h2>
        <span className={cn("inline-flex items-center gap-1.5 text-xs font-bold", connected ? "text-emerald-300" : "text-amber-300")}>
          {connected ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
          {connected ? "Bağlı" : "Bağlı değil"}
        </span>
      </div>
      {!info.telegramBotReady ? (
        <p className="text-xs text-amber-300">Telegram botu henüz kurulmadı — yakında aktif olacak.</p>
      ) : (
        <ol className="text-sm text-slate-300 list-decimal pl-5 space-y-1">
          <li>
            Telegram&apos;da {info.telegramBotUsername ? <b className="text-white">@{info.telegramBotUsername}</b> : "botumuzu"} aç ve <b className="text-white">/start</b> yaz.
          </li>
          <li>Bot sana bir sayı (sohbet ID) söyler. Aşağıya yapıştırıp Kaydet&apos;e bas.</li>
          <li>&quot;Deneme mesajı gönder&quot; ile bağlantıyı dene.</li>
        </ol>
      )}
      <div className="flex flex-wrap gap-2">
        <input
          value={chatId}
          onChange={(e) => setChatId(e.target.value.trim())}
          placeholder="Sohbet ID (ör. 123456789)"
          inputMode="numeric"
          aria-label="Telegram sohbet ID"
          className={cn(INPUT, "flex-1 min-w-[180px]")}
        />
        <button onClick={() => void run("save")} disabled={busy !== null} className={GRADIENT_BTN}>
          {busy === "save" ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Kaydet
        </button>
        <button onClick={() => void run("test")} disabled={busy !== null || !connected} className={GHOST_BTN}>
          {busy === "test" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Deneme mesajı gönder
        </button>
      </div>
      {msg && <p className={cn("text-sm", msg.ok ? "text-emerald-300" : "text-rose-300")}>{msg.text}</p>}
    </section>
  );
}

function PrefsCard({ prefs, onToggle, err }: { prefs: Prefs; onToggle: (k: PartnerPrefKey, v: boolean) => void; err: string | null }) {
  return (
    <section className={cn(CARD, "space-y-3")}>
      <h2 className="text-sm font-black uppercase tracking-wide text-slate-300">Hangi bildirimler gelsin?</h2>
      <div className="divide-y divide-slate-800">
        {PARTNER_PREF_KEYS.map((k) => (
          <label key={k} className="flex items-center justify-between gap-4 py-3 cursor-pointer">
            <span>
              <span className="block text-sm font-semibold">{PREF_TEXT[k].title}</span>
              <span className="block text-xs text-slate-500">{PREF_TEXT[k].hint}</span>
            </span>
            <input type="checkbox" className="h-5 w-5 accent-fuchsia-500 shrink-0" checked={prefs[k]} onChange={(e) => onToggle(k, e.target.checked)} />
          </label>
        ))}
      </div>
      {err && <p className="text-sm text-rose-300">{err}</p>}
    </section>
  );
}

export default function PartnerNotificationsPage() {
  const [info, setInfo] = useState<TelegramInfo | null>(null);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [prefErr, setPrefErr] = useState<string | null>(null);

  const loadInfo = useCallback(async () => {
    const res = await requestJson<{ data: TelegramInfo }>("/api/settings/notifications");
    setInfo(res.data);
  }, []);

  useEffect(() => {
    Promise.all([loadInfo(), requestJson<{ notifyPrefs?: unknown }>("/api/partner/settings").then((s) => setPrefs(allOn(s.notifyPrefs)))]).catch((e) =>
      setLoadErr(errText(e, "Yüklenemedi"))
    );
  }, [loadInfo]);

  async function toggle(key: PartnerPrefKey, value: boolean) {
    if (!prefs) return;
    const previous = prefs;
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    setPrefErr(null);
    try {
      await requestJson("/api/partner/settings", "PATCH", { notifyPrefs: next });
    } catch (e) {
      setPrefs(previous);
      setPrefErr(errText(e, "Kaydedilemedi"));
    }
  }

  if (loadErr) return <p className="text-sm text-rose-300">{loadErr}</p>;
  if (!info || !prefs) {
    return (
      <p className="text-sm text-slate-400 inline-flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
      </p>
    );
  }
  return (
    <div className="grid lg:grid-cols-2 gap-6 items-start">
      <TelegramCard info={info} onSaved={() => void loadInfo()} />
      <PrefsCard prefs={prefs} onToggle={(k, v) => void toggle(k, v)} err={prefErr} />
    </div>
  );
}
