"use client";

// Kaptan Paneli → Ayarlar (posta kodları, Telegram ipucu, admin: eklenti ana kaynak + Kaptan hesapları).
import { useEffect, useState } from "react";
import { SettingsTab } from "../settings-tab";

export default function AyarlarPage() {
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch("/api/kaptan/status", { cache: "no-store" });
        if (r.ok) setIsAdmin((await r.json()).role === "admin");
      } catch {
        // rol alınamazsa admin bölümleri gizli kalır
      }
    })();
  }, []);

  return <SettingsTab isAdmin={isAdmin} />;
}
