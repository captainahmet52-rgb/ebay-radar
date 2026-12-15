"use client";

// Ana sayfa daveti: eBay mağazası bağlı, Telegram bağlı değil, bot kurulu → tek tıkla bağlat.
// Bağlanınca kart "Telegram bağlı ✅" gösterip sayfa yenilenene dek kalır (kapatma butonu yok).
import { useEffect, useState } from "react";
import useSWR from "swr";
import { Send } from "lucide-react";
import { Card } from "@/components/ui/card";
import { TelegramConnect } from "@/components/telegram-connect";

interface NotificationInfo {
  data?: { telegramChatId?: string; telegramBotReady?: boolean; telegramBotUsername?: string | null };
}

const fetcher = (url: string) => fetch(url).then((r) => r.json());

export function shouldShowTelegramPrompt(hasEbayAccount: boolean, info: NotificationInfo | undefined): boolean {
  const d = info?.data;
  if (!hasEbayAccount || !d) return false;
  return !d.telegramChatId && Boolean(d.telegramBotReady) && Boolean(d.telegramBotUsername);
}

export function TelegramPromptCard({ hasEbayAccount }: { hasEbayAccount: boolean }) {
  const { data } = useSWR<NotificationInfo>(hasEbayAccount ? "/api/settings/notifications" : null, fetcher, {
    revalidateOnFocus: false,
  });
  const should = shouldShowTelegramPrompt(hasEbayAccount, data);
  // Bir kez görününce kalır: bağlanınca "Telegram bağlı ✅" görünsün, kart kaybolmasın
  const [latched, setLatched] = useState(false);
  useEffect(() => {
    if (should) setLatched(true);
  }, [should]);
  if (!should && !latched) return null;

  return (
    <Card className="p-4 sm:p-6 border-sky-500/20">
      <h2 className="text-base sm:text-lg font-semibold text-white flex items-center gap-2">
        <Send className="h-5 w-5 text-sky-400" /> Telegram&apos;ı bağla, mağazandan anında haber al
      </h2>
      <p className="text-sm text-slate-400 mt-1 mb-4">Alıcı mesajı, şikâyet, yeni satış ya da bir sorun olunca telefonuna düşsün.</p>
      <TelegramConnect bot="customer" />
    </Card>
  );
}
