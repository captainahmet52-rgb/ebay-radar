"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import useSWRInfinite from "swr/infinite";
import { motion } from "framer-motion";
import { MessageSquare, Send, Bot, AlertCircle, CheckCircle2, User, ShieldAlert, ChevronDown } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { fetcher } from "@/lib/fetcher";
import { cn, formatDate } from "@/lib/utils";
import { OrderMessagesCard } from "./order-messages-card";
import { groupThreads, MANUAL_REPLY_MAX, MESSAGES_WINDOW_DAYS } from "@/lib/ebay/messages-core";

interface Msg {
  id: string;
  itemId: string | null;
  sender: string | null;
  subject: string | null;
  body: string;
  category: string | null;
  status: string;
  reply: string | null;
  error: string | null;
  createdAt: string;
  store: string;
  canReply: boolean;
}

interface MsgPage {
  data: Msg[];
  meta: { nextCursor: string | null };
}

interface Notice {
  id: string;
  store: string;
  subject: string | null;
  body: string;
  kind: string;
  receivedAt: string;
}

const NOTICE_KIND: Record<string, { label: string; cls: string }> = {
  restriction: { label: "Kısıtlama", cls: "bg-red-500/15 text-red-300" },
  limit: { label: "Satış limiti", cls: "bg-amber-500/15 text-amber-300" },
  policy: { label: "Politika", cls: "bg-amber-500/15 text-amber-300" },
  other: { label: "Bilgi", cls: "bg-slate-500/15 text-slate-300" },
};

const CATEGORY_TR: Record<string, string> = {
  question: "Ürün sorusu",
  shipping: "Kargo sorusu",
  return: "İade / iptal",
  complaint: "Şikâyet",
  other: "Diğer",
};

const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  new: { label: "Yeni", cls: "bg-blue-500/15 text-blue-300" },
  replied: { label: "Cevaplandı", cls: "bg-emerald-500/15 text-emerald-300" },
  escalated: { label: "Senin cevabın bekliyor", cls: "bg-amber-500/15 text-amber-300" },
  failed: { label: "Gönderilemedi", cls: "bg-red-500/15 text-red-300" },
  skipped: { label: "Atlandı", cls: "bg-slate-500/15 text-slate-300" },
};

export default function MessagesPage() {
  const { data, size, setSize, isLoading, isValidating, error, mutate } = useSWRInfinite<MsgPage>(
    (idx, prev) => {
      if (prev && !prev.meta.nextCursor) return null;
      return `/api/messages${idx > 0 && prev ? `?cursor=${prev.meta.nextCursor}` : ""}`;
    },
    fetcher,
    { revalidateFirstPage: true }
  );

  const items = useMemo(() => (data ?? []).flatMap((p) => p.data), [data]);
  const threads = useMemo(() => groupThreads(items), [items]);
  const hasMore = Boolean(data && data[data.length - 1]?.meta.nextCursor);
  const waiting = items.filter((m) => m.status === "escalated" && m.canReply).length;

  return (
    <div className="ln-mesaj space-y-6 max-w-6xl mx-auto">
      <div>
        <h1 className="ln-baslik flex items-center gap-2">
          <MessageSquare className="h-7 w-7" /> Mesajlar
          {waiting > 0 && <span className="ln-sayac">{waiting}</span>}
        </h1>
        <p className="ln-not max-w-2xl">
          Son {MESSAGES_WINDOW_DAYS} günün alıcı mesajları. Basit sorulara otomatik cevap gider; iade/şikâyet gibi konular burada
          senin cevabını bekler.
        </p>
      </div>

      <NoticesSection />

      {waiting > 0 && (
        <p className="ln-uyari">
          <AlertCircle className="h-5 w-5 flex-shrink-0" /> {waiting} mesaj senin cevabını bekliyor.
        </p>
      )}

      <div className="ln-mesaj-izgara">
        <div className="min-w-0 space-y-4">
          {error ? (
            <Card className="p-6 text-sm text-red-300">Mesajlar yüklenemedi. Sayfayı yenile.</Card>
          ) : isLoading ? (
            Array.from({ length: 3 }).map((_, i) => <div key={i} className="shimmer h-28" />)
          ) : threads.length === 0 ? (
            <div className="ln-bos">
              <MessageSquare className="h-10 w-10" aria-hidden="true" />
              <p>Son {MESSAGES_WINDOW_DAYS} günde mesaj yok</p>
            </div>
          ) : (
            <>
              {threads.map((t) => (
                <Card key={t.key} className={cn("ln-sohbet p-4 space-y-3", t.messages.some((m) => m.status === "escalated" && m.canReply) && "ln-bekler")}>
                  <div className="flex items-center gap-3">
                    <span className="ln-avatar-alici" aria-hidden="true">{t.sender?.[0]?.toUpperCase() ?? <User className="h-5 w-5" />}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-white break-all">{t.sender ?? "Bilinmeyen alıcı"}</p>
                      <p className="text-xs text-slate-400">Ürün <span className="font-mono break-all">{t.itemId ?? "?"}</span></p>
                    </div>
                    <span className="text-xs text-slate-400">{formatDate(t.lastAt)}</span>
                  </div>
                  {t.messages.map((m) => (
                    <MessageRow key={m.id} msg={m} onSent={() => mutate()} />
                  ))}
                </Card>
              ))}
              {hasMore && (
                <div className="text-center">
                  <Button variant="ghost" onClick={() => setSize(size + 1)} loading={isValidating}>
                    Daha fazla yükle
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
        <OrderMessagesCard />
      </div>
    </div>
  );
}

function NoticesSection() {
  const { data } = useSWR<{ data: Notice[] }>("/api/messages/notices", fetcher);
  const [openId, setOpenId] = useState<string | null>(null);
  const notices = data?.data ?? [];
  if (notices.length === 0) return null;
  return (
    <Card className="ln-uyarilar p-4 space-y-3 border-amber-500/30">
      <h2 className="text-base font-semibold text-white flex items-center gap-2">
        <ShieldAlert className="h-5 w-5 text-amber-400" /> eBay&apos;den gelen uyarılar
      </h2>
      <ul className="space-y-2">
        {notices.map((n) => {
          const k = NOTICE_KIND[n.kind] ?? NOTICE_KIND.other;
          const open = openId === n.id;
          return (
            <li key={n.id} className="rounded-xl border border-white/10 p-3">
              <button
                type="button"
                className="flex w-full flex-wrap items-center gap-2 text-left text-sm"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : n.id)}
              >
                <span className={cn("rounded-full px-2 py-0.5 text-xs", k.cls)}>{k.label}</span>
                <span className="font-semibold text-white break-words min-w-0 flex-1 basis-40">{n.subject ?? "(konu yok)"}</span>
                <span className="text-xs text-slate-400">{n.store} · {formatDate(n.receivedAt)}</span>
                <ChevronDown className={cn("h-4 w-4 text-slate-400 transition-transform", open && "rotate-180")} />
              </button>
              {open && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-300">{n.body}</p>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function MessageRow({ msg: m, onSent }: { msg: Msg; onSent: () => void }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const st = STATUS_STYLE[m.status] ?? STATUS_STYLE.new;

  async function send() {
    setSending(true);
    setErr(null);
    try {
      const res = await fetch("/api/messages/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: m.id, body: text }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Gönderilemedi");
      setText("");
      onSent();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gönderilemedi");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span key={m.status} className={cn("ln-g-durum px-2.5 py-1 rounded-full font-semibold", st.cls)}>{st.label}</span>
        {m.category && <span className="text-slate-400">{CATEGORY_TR[m.category] ?? m.category}</span>}
        <span className="text-slate-400">· {m.store}</span>
        <span className="text-slate-400 ml-auto">{formatDate(m.createdAt)}</span>
      </div>
      <div className="ln-balon">
        {m.subject && <p className="text-xs text-slate-400 mb-1">{m.subject}</p>}
        <p className="text-sm text-slate-200 whitespace-pre-wrap break-words">{m.body}</p>
      </div>

      {m.reply && (
        <div className="ln-balon ln-balon-ben">
          <p className="text-xs flex items-center gap-1 mb-1 opacity-90">
            <Bot className="h-3 w-3" /> Gönderilen cevap
          </p>
          <p className="text-sm whitespace-pre-wrap break-words">{m.reply}</p>
        </div>
      )}
      {m.error && m.status === "failed" && (
        <p className="text-xs text-red-300 flex items-center gap-1">
          <AlertCircle className="h-3 w-3" /> {m.error}
        </p>
      )}

      {m.canReply ? (
        <div className="space-y-2 pt-1">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={MANUAL_REPLY_MAX}
            rows={3}
            placeholder="Cevabını yaz… (link, e-posta ve telefon yazma — eBay yasaklar)"
            className="w-full rounded-xl bg-slate-900/60 border border-slate-700/50 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500/60"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-400">
              {text.length}/{MANUAL_REPLY_MAX}
            </span>
            <Button size="sm" className="min-h-10 sm:min-h-0" onClick={send} loading={sending} disabled={text.trim().length === 0}>
              <Send className="h-3.5 w-3.5" /> Gönder
            </Button>
          </div>
          {err && <p className="text-xs text-red-300">{err}</p>}
        </div>
      ) : m.status === "replied" ? (
        <p className="text-xs text-emerald-400 flex items-center gap-1">
          <CheckCircle2 className="h-3 w-3" /> Cevaplandı
        </p>
      ) : null}
    </div>
  );
}
