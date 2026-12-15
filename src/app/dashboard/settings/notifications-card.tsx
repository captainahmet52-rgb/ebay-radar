"use client";

// Telegram bildirimi + eBay alıcı mesajlarına otomatik cevap ayarı.
import { useState } from "react";
import useSWR from "swr";
import { Bell, MessageSquare } from "lucide-react";
import { TelegramConnect } from "@/components/telegram-connect";
import { Card } from "@/components/ui/card";

interface RecentMessage {
  id: string;
  sender: string;
  subject: string | null;
  body: string;
  category: string | null;
  status: string;
  reply: string | null;
  createdAt: string;
}

interface NotificationSettings {
  telegramChatId: string;
  ebayAutoReplyEnabled: boolean;
  telegramBotReady: boolean;
  telegramBotUsername: string | null;
  recentMessages: RecentMessage[];
}

const STATUS_LABEL: Record<string, string> = {
  new: "Yeni",
  replied: "Otomatik cevaplandı",
  escalated: "Sana bırakıldı",
  skipped: "Atlandı",
  failed: "Gönderilemedi",
};

const fetcher = (url: string) => fetch(url).then((r) => r.json());

export function NotificationsCard() {
  const { data, mutate } = useSWR<{ data?: NotificationSettings }>("/api/settings/notifications", fetcher);
  const s = data?.data;
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const save = async (patch: Partial<Pick<NotificationSettings, "ebayAutoReplyEnabled">>) => {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/settings/notifications", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const j = await res.json().catch(() => ({}));
      setMsg(res.ok ? { text: "Kaydedildi", ok: true } : { text: j.error ?? "Kaydedilemedi", ok: false });
      await mutate();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-4 sm:p-6">
      <div className="mb-4 sm:mb-6">
        <h2 className="text-lg font-semibold text-white flex items-center gap-2">
          <Bell className="h-5 w-5 text-violet-400" /> Bildirimler & Alıcı Mesajları
        </h2>
        <p className="text-sm text-slate-400 mt-1">
          eBay alıcı soruları 15 dakikada bir kontrol edilir. Basit sorular (kargo, stok, beden…) otomatik
          cevaplanır; iade/şikayet gibi hassas mesajlar sana Telegram&apos;dan iletilir.
        </p>
      </div>

      <div className="space-y-5">
        <label className="flex items-center justify-between gap-4 p-3 sm:p-4 bg-slate-800/50 border border-slate-700/30 rounded-xl">
          <span>
            <span className="block text-sm font-medium text-white">Otomatik cevap</span>
            <span className="block text-xs text-slate-400">Kapalıysa tüm mesajlar sadece sana iletilir.</span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-violet-500"
            checked={s?.ebayAutoReplyEnabled ?? true}
            disabled={!s || saving}
            onChange={(e) => save({ ebayAutoReplyEnabled: e.target.checked })}
          />
        </label>

        <div className="p-3 sm:p-4 bg-slate-800/50 border border-slate-700/30 rounded-xl space-y-3">
          <p className="text-sm font-medium text-white">Telegram</p>
          <TelegramConnect bot="customer" onChange={() => void mutate()} />
        </div>

        {msg && <p className={`text-sm ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</p>}

        {s && s.recentMessages.length > 0 && (
          <div>
            <p className="text-sm font-medium text-white mb-2 flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-slate-400" /> Son alıcı mesajları
            </p>
            <div className="space-y-2">
              {s.recentMessages.map((m) => (
                <div key={m.id} className="p-3 rounded-lg bg-slate-900/40 border border-slate-700/30 text-xs">
                  <div className="flex justify-between gap-2 text-slate-400">
                    <span className="truncate">{m.sender}</span>
                    <span>{STATUS_LABEL[m.status] ?? m.status}</span>
                  </div>
                  <p className="text-slate-200 mt-1 line-clamp-2">{m.body}</p>
                  {m.reply && <p className="text-emerald-300/80 mt-1 line-clamp-2">↳ {m.reply}</p>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
