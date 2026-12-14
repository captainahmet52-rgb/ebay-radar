// Canlı destek sohbetini (Tawk) açar — gerekirse ÖNCE yükler.
// Ödeme sağlayıcısı olmadığı sürece (Lemon Squeezy kaldırıldı, 2026-07-17)
// paket satın alma bu kanaldan manuel yürütülür: müşteri sohbete yazar,
// admin panelden hesap aktive edilir.
//
// KVKK (2026-11-16): Tawk yurt dışı bir hizmettir; sayfa açılınca yüklenirse
// her ziyaretçinin IP'si yurt dışına gider. Bu yüzden yalnız kullanıcı sohbeti
// açmak istediğinde yüklenir (gizlilik politikasında belirtilir).

import { LEGAL } from "@/lib/site";

interface TawkApi {
  maximize?: () => void;
  onLoad?: () => void;
}

type TawkWindow = Window & { Tawk_API?: TawkApi; Tawk_LoadStart?: Date };

const TAWK_ID = process.env.NEXT_PUBLIC_TAWK_ID;
export const SUPPORT_CHAT_LOADED_EVENT = "support-chat-loaded";

let loading = false;

export function isSupportChatConfigured(): boolean {
  return Boolean(TAWK_ID);
}

export function openSupportChat(): void {
  const w = window as TawkWindow;
  if (typeof w.Tawk_API?.maximize === "function") {
    w.Tawk_API.maximize();
    return;
  }
  if (!TAWK_ID) {
    alert(`Satın almak için bize ${LEGAL.supportEmail} adresinden yazın.`);
    return;
  }
  if (loading) return;
  loading = true;

  w.Tawk_API = w.Tawk_API ?? {};
  w.Tawk_LoadStart = new Date();
  w.Tawk_API.onLoad = () => {
    window.dispatchEvent(new Event(SUPPORT_CHAT_LOADED_EVENT));
    w.Tawk_API?.maximize?.();
  };

  const s = document.createElement("script");
  s.async = true;
  s.src = `https://embed.tawk.to/${TAWK_ID}`;
  s.charset = "UTF-8";
  s.setAttribute("crossorigin", "*");
  s.onerror = () => {
    loading = false;
    alert(`Canlı destek açılamadı — bize ${LEGAL.supportEmail} adresinden yazın.`);
  };
  document.head.appendChild(s);
}
