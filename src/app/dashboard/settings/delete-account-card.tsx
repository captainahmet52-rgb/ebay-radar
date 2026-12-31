"use client";

import { useState } from "react";
import useSWR from "swr";
import { signOut } from "next-auth/react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LEGAL } from "@/lib/site";

interface Status { staff: boolean; openOrders: number; activeListings: number; balanceUsd: number; confirmWith: "email" | "password" }

const fetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Hesap durumu alınamadı");
  return res.json();
};

export function DeleteAccountCard() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { data, error: loadError } = useSWR<{ data: Status }>(open ? "/api/user/account" : null, fetcher);
  const s = data?.data;
  const mail = <a className="underline" href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</a>;

  const remove = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/user/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(s?.confirmWith === "email" ? { email } : { password }),
      });
      if (res.ok) return await signOut({ callbackUrl: "/" });
      const j = await res.json().catch(() => ({}));
      setError(j.error ?? "Hesap silinemedi");
    } catch {
      setError("Bağlantı kurulamadı, tekrar dene");
    }
    setBusy(false);
  };

  return (
    <Card className="p-4 sm:p-6">
      <div id="hesap-sil" className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Hesabımı sil</h2>
          <p className="text-sm text-slate-400 mt-1">Hesabını ve Lean Automation&apos;daki verilerini kalıcı olarak siler.</p>
        </div>
        {!open && (
          <Button variant="danger" size="sm" onClick={() => setOpen(true)}>
            <Trash2 className="h-4 w-4" /> Hesabımı sil
          </Button>
        )}
      </div>

      {open && (
        <div className="mt-4 space-y-4 text-sm text-slate-300">
          {loadError && <p role="alert" className="text-red-400">{loadError.message}. Sayfayı yenile.</p>}
          {!s && !loadError && <p>Kontrol ediliyor…</p>}
          {s?.staff && <p>Ekip ve partner hesapları buradan silinmez. {mail} adresine yaz.</p>}
          {s && !s.staff && s.openOrders > 0 && (
            <p>Kargolanmamış {s.openOrders} siparişin var. Önce onları tamamla ya da iptal et, sonra hesabını silebilirsin. Takılırsan {mail} adresine yaz.</p>
          )}
          {s && !s.staff && s.openOrders === 0 && (
            <form onSubmit={remove} className="space-y-4">
              <ul className="list-disc pl-5 space-y-1">
                <li>Bağlı mağazaların, ürünlerin, siparişlerin, mesajların ve yüklediğin görseller silinir. <strong>Geri alınamaz.</strong></li>
                <li>
                  Pazar yerindeki ilanların kapanmaz{s.activeListings > 0 ? ` (eBay'de ${s.activeListings} açık ilanın var)` : ""}. Stok ve fiyat takibi durur.
                  Satışa devam etmeyeceksen önce ilanlarını kapat.
                </li>
                {s.balanceUsd > 0 && (
                  <li>Cüzdanındaki ${s.balanceUsd.toFixed(2)} de silinir. İade istiyorsan silmeden önce {mail} adresine yaz.</li>
                )}
                <li>Yedeklerdeki kopyalar en geç 30 gün içinde silinir.</li>
              </ul>
              {s.confirmWith === "email" ? <Input id="delete-account-email" label="Onaylamak için e-posta adresini yaz" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /> : <Input id="delete-account-password" label="Onaylamak için şifreni yaz" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}
              {error && <p role="alert" className="text-red-400">{error}</p>}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="danger" loading={busy} disabled={s.confirmWith === "email" ? !email : !password}>Kalıcı olarak sil</Button>
                <Button type="button" variant="ghost" disabled={busy} onClick={() => { setOpen(false); setPassword(""); setError(""); }}>Vazgeç</Button>
              </div>
            </form>
          )}
        </div>
      )}
    </Card>
  );
}
