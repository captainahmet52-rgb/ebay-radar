"use client";

// Kaptan → AI Yardımcı: yalnız teşhis. Kayıtlara bakar, ne yapılacağını söyler; hiçbir şeyi değiştirmez.
import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Loader2, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ChatItem } from "@/lib/kaptan/assistant";

const MAX_CHARS = 2000;

type RobotPose = "anlatiyor" | "dusunuyor" | "uyari";

function Robot({ pose, size, className }: { pose: RobotPose; size: number; className?: string }) {
  return (
    <Image
      src={`/brand/robot-${pose}.webp`}
      alt="AI Yardımcı robot"
      width={size}
      height={size}
      className={cn("flex-shrink-0 object-contain", className)}
    />
  );
}

function Bubble({ m }: { m: ChatItem }) {
  const mine = m.role === "user";
  return (
    <div className={cn("flex items-end gap-2", mine ? "justify-end" : "justify-start")}>
      {!mine && <Robot pose="anlatiyor" size={28} className="mb-1 rounded-full" />}
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap break-words",
          mine ? "bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white" : "bg-slate-800/80 border border-slate-700 text-slate-100"
        )}
      >
        {m.content}
      </div>
    </div>
  );
}

export default function YardimciPage() {
  const [messages, setMessages] = useState<ChatItem[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/kaptan/assistant", { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setErr(j.error || "Sohbet yüklenemedi");
    setMessages(j.messages);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function send() {
    const msg = text.trim();
    if (!msg || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/kaptan/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return setErr(j.error || "Cevap alınamadı");
      setMessages((prev) => [...(prev ?? []), j.user, j.assistant].slice(-50));
      setText("");
    } catch {
      setErr("Bağlantı kurulamadı, tekrar dene");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Robot pose="anlatiyor" size={40} className="rounded-xl border border-violet-500/30 bg-violet-500/10" />
          <div>
            <h1 className="text-2xl font-black">AI Yardımcı</h1>
            <p className="text-sm text-slate-400 max-w-xl">
              Eklentide ya da panelde bir sorun mu var? Yaz: kayıtlara bakar, sebebini ve adım adım ne yapacağını söyler. Hiçbir şeyi değiştirmez.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-300">
          <span className="w-2 h-2 rounded-full bg-emerald-400" /> Çevrimiçi
        </span>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 h-[55vh] overflow-y-auto space-y-3">
        {!messages ? (
          <p className="text-sm text-slate-400 inline-flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
          </p>
        ) : messages.length === 0 ? (
          <div className="h-full grid place-items-center text-center text-slate-500 text-sm">
            <div className="space-y-2">
              <Robot pose="anlatiyor" size={96} className="mx-auto" />
              <p>Örnek: &quot;US stok eklentisi neden durdu?&quot; ya da &quot;Bekleyen siparişler neden birikti?&quot;</p>
            </div>
          </div>
        ) : (
          messages.map((m) => <Bubble key={m.id} m={m} />)
        )}
        {busy && (
          <p className="text-sm text-slate-400 inline-flex items-center gap-2">
            <Robot pose="dusunuyor" size={40} /> Kayıtlara bakıyorum…
          </p>
        )}
        <div ref={bottomRef} />
      </div>

      {err && (
        <p className="flex items-center gap-2 text-sm text-rose-300 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2">
          <Robot pose="uyari" size={32} /> {err}
        </p>
      )}

      <div className="flex gap-2 items-end">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          rows={2}
          maxLength={MAX_CHARS}
          placeholder="Sorunu yaz… (Enter gönderir, Shift+Enter yeni satır)"
          className="flex-1 resize-none rounded-xl bg-slate-900 border border-slate-700 px-3 py-2.5 text-sm focus:border-violet-500 outline-none"
        />
        <button
          onClick={() => void send()}
          disabled={busy || !text.trim()}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Gönder
        </button>
      </div>
    </div>
  );
}
