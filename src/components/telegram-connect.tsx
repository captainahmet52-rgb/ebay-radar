"use client";

// Tek tıkla Telegram bağlama: "Telegram'ı bağla" butonu (+ masaüstünde telefonla okutulan QR).
// Bot sohbeti hesaba kendisi bağlar; kimse sohbet ID'si kopyalamaz. bot="customer" müşteri botu,
// bot="ops" ekip botu (Kaptan / partner / sahip).
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";

export type TelegramConnectBot = "customer" | "ops";

interface Props {
  bot: TelegramConnectBot;
  /** "Deneme mesajı gönder" için uç nokta (POST). Varsayılan: müşteri testi. */
  testEndpoint?: string;
  /** Bağlantı kurulunca (ya da kaldırılınca) üst bileşeni haberdar eder. */
  onChange?: () => void;
}

interface Info {
  telegramChatId: string;
  telegramLinkPending: boolean;
  ready: boolean;
}

const POLL_MS = 3000;
const POLL_MAX_MS = 15 * 60 * 1000;
const DEFAULT_TEST = "/api/settings/notifications/test";

async function loadInfo(bot: TelegramConnectBot): Promise<Info | null> {
  const res = await fetch("/api/settings/notifications", { cache: "no-store" });
  if (!res.ok) return null;
  const j = (await res.json().catch(() => null)) as { data?: Record<string, unknown> } | null;
  const d = j?.data;
  if (!d) return null;
  const token = bot === "ops" ? d.telegramOpsBotReady : d.telegramBotReady;
  const username = bot === "ops" ? d.telegramOpsBotUsername : d.telegramBotUsername;
  return {
    telegramChatId: typeof d.telegramChatId === "string" ? d.telegramChatId : "",
    telegramLinkPending: Boolean(d.telegramLinkPending),
    ready: Boolean(token) && Boolean(username),
  };
}

export function TelegramConnect({ bot, testEndpoint = DEFAULT_TEST, onChange }: Props) {
  const [info, setInfo] = useState<Info | null>(null);
  const [linking, setLinking] = useState(false);
  const [busy, setBusy] = useState<"link" | "test" | "save" | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [chatId, setChatId] = useState("");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const mounted = useRef(true);

  const stopPolling = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  }, []);

  useEffect(() => {
    mounted.current = true;
    void loadInfo(bot).then((i) => {
      if (mounted.current) setInfo(i ?? { telegramChatId: "", telegramLinkPending: false, ready: false });
    });
    return () => {
      mounted.current = false;
      stopPolling();
    };
  }, [bot, stopPolling]);

  const startPolling = useCallback(() => {
    stopPolling();
    const startedAt = Date.now();
    timer.current = setInterval(() => {
      if (Date.now() - startedAt > POLL_MAX_MS) {
        stopPolling();
        if (mounted.current) {
          setLinking(false);
          setMsg({ text: "Bağlantının süresi doldu. Butona tekrar bas.", ok: false });
        }
        return;
      }
      void loadInfo(bot).then((i) => {
        if (!mounted.current || !i) return;
        // Bağlandı: sohbet dolu ve bağlama bağlantısı artık beklemede değil
        if (i.telegramChatId && !i.telegramLinkPending) {
          stopPolling();
          setInfo(i);
          setLinking(false);
          setUrl(null);
          setQr(null);
          setMsg(null);
          onChange?.();
        }
      });
    }, POLL_MS);
  }, [bot, onChange, stopPolling]);

  async function connect() {
    setBusy("link");
    setMsg(null);
    try {
      const res = await fetch("/api/settings/telegram/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bot }),
      });
      const j = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !j.url) {
        setMsg({ text: j.error ?? "Bağlantı hazırlanamadı, biraz sonra tekrar dene", ok: false });
        return;
      }
      setUrl(j.url);
      setLinking(true);
      window.open(j.url, "_blank", "noopener,noreferrer");
      try {
        const QRCode = (await import("qrcode")).default;
        const data = await QRCode.toDataURL(j.url, { margin: 1, width: 176, color: { dark: "#0f172a", light: "#ffffff" } });
        if (mounted.current) setQr(data);
      } catch {
        // QR üretilemezse buton ve bağlantı yine çalışır
      }
      startPolling();
    } catch {
      setMsg({ text: "Bağlantı kurulamadı, internetini kontrol edip tekrar dene", ok: false });
    } finally {
      setBusy(null);
    }
  }

  async function sendTest() {
    setBusy("test");
    setMsg(null);
    try {
      const res = await fetch(testEndpoint, { method: "POST" });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setMsg(
        res.ok
          ? { text: "Deneme mesajı gönderildi — Telegram'a bak", ok: true }
          : { text: `${j.error ?? "Gönderilemedi"} — gelmediyse 'Başka hesap bağla' ile yeniden bağla`, ok: false }
      );
    } finally {
      setBusy(null);
    }
  }

  async function saveManual() {
    setBusy("save");
    setMsg(null);
    try {
      const res = await fetch("/api/settings/notifications", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ telegramChatId: chatId.trim() }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setMsg({ text: j.error ?? "Kaydedilemedi", ok: false });
        return;
      }
      setInfo(await loadInfo(bot));
      setMsg({ text: "Kaydedildi", ok: true });
      onChange?.();
    } finally {
      setBusy(null);
    }
  }

  if (!info) return <p className="text-xs text-slate-500">Yükleniyor…</p>;
  if (!info.ready) return <p className="text-xs text-amber-400">Telegram botu henüz kurulmadı — yakında aktif.</p>;

  const connected = Boolean(info.telegramChatId) && !linking;

  return (
    <div className="space-y-3">
      {connected ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-300">
            <CheckCircle2 className="h-4 w-4" /> Telegram bağlı ✅
          </span>
          <Button size="sm" variant="secondary" loading={busy === "test"} onClick={() => void sendTest()}>
            <Send className="h-4 w-4" /> Deneme mesajı gönder
          </Button>
          <button type="button" onClick={() => void connect()} className="text-xs text-slate-400 underline hover:text-white" disabled={busy !== null}>
            Başka hesap bağla
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <div className="space-y-2">
            <Button size="md" loading={busy === "link"} onClick={() => void connect()}>
              <Send className="h-4 w-4" /> Telegram&apos;ı bağla
            </Button>
            {linking && url && (
              <p className="text-xs text-slate-400 max-w-xs">
                Telegram açılınca <b className="text-slate-200">Başlat</b>&apos;a bas, burası kendiliğinden bağlanır. Açılmadıysa{" "}
                <a href={url} target="_blank" rel="noopener noreferrer" className="text-violet-300 underline">
                  buraya dokun
                </a>
                .
              </p>
            )}
          </div>
          {linking && qr && (
            <div className="hidden sm:block text-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="Telegram bağlama QR kodu" width={132} height={132} className="rounded-lg bg-white p-1" />
              <p className="mt-1 text-xs text-slate-400">Telefonundan okut</p>
            </div>
          )}
        </div>
      )}

      {msg && <p className={`text-sm ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</p>}

      <details className="text-xs text-slate-500">
        <summary className="cursor-pointer hover:text-slate-300">Elle bağla</summary>
        <div className="mt-2 flex flex-wrap gap-2">
          <input
            value={chatId}
            onChange={(e) => setChatId(e.target.value.trim())}
            placeholder="Sohbet ID (ör. 123456789)"
            inputMode="numeric"
            aria-label="Telegram sohbet ID"
            className="flex-1 min-w-[160px] rounded-lg bg-slate-900/60 border border-slate-700 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
          />
          <Button size="sm" variant="secondary" loading={busy === "save"} disabled={!chatId} onClick={() => void saveManual()}>
            Kaydet
          </Button>
        </div>
      </details>
    </div>
  );
}
