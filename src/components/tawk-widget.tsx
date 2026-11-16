"use client";

import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import {
  isSupportChatConfigured,
  openSupportChat,
  SUPPORT_CHAT_LOADED_EVENT,
} from "@/lib/open-support-chat";

/**
 * Canlı destek düğmesi (sağ alt köşe). Tawk.to scripti sayfa açılışında DEĞİL,
 * kullanıcı tıklayınca yüklenir — KVKK: ziyaretçinin IP'si izinsiz yurt dışına
 * gitmesin. Yüklendikten sonra Tawk'ın kendi balonu devralır, bu düğme gizlenir.
 *
 * ID Coolify env'den okunur: `NEXT_PUBLIC_TAWK_ID = "propertyId/widgetId"`.
 * ID yoksa hiçbir şey render edilmez.
 */
export function TawkWidget() {
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const onLoaded = () => setLoaded(true);
    window.addEventListener(SUPPORT_CHAT_LOADED_EVENT, onLoaded);
    return () => window.removeEventListener(SUPPORT_CHAT_LOADED_EVENT, onLoaded);
  }, []);

  if (!isSupportChatConfigured() || loaded) return null;

  return (
    <button
      type="button"
      onClick={openSupportChat}
      title="Sohbet, yurt dışındaki tawk.to hizmeti üzerinden açılır"
      className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 rounded-full bg-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-lg hover:bg-violet-500"
    >
      <MessageCircle className="h-4 w-4" />
      Canlı destek
    </button>
  );
}
