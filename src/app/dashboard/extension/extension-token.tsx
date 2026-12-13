"use client";

// Eklenti anahtarı — Kendin Gönder için eklentinin panele bağlanmasını sağlar.
// Anahtar yalnız oluşturulduğu an gösterilir (DB'de özeti durur), sonra görülemez.
import { useState } from "react";
import useSWR from "swr";
import { KeyRound, Copy, Trash2 } from "lucide-react";
import { fetcher } from "@/lib/fetcher";

interface TokenRow {
  id: string;
  name: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}

export function ExtensionTokenCard() {
  const { data, mutate } = useSWR("/api/extension/token", fetcher);
  const tokens: TokenRow[] = data?.data ?? [];
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/extension/token", { method: "POST" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(j.error ?? "Anahtar oluşturulamadı.");
        return;
      }
      setFresh(j.data.token);
      mutate();
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    if (!confirm("Bu anahtarı iptal edersen eklenti bağlantısı kopar. Emin misin?")) return;
    await fetch(`/api/extension/token?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    mutate();
  };

  return (
    <div className="rounded-2xl border border-slate-700/50 bg-slate-900/60 p-4 sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <p className="text-white font-semibold flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-violet-400" /> Eklenti anahtarı
          </p>
          <p className="text-sm text-slate-400 mt-1">
            Eklenti → Ayarlar → &quot;Eklenti anahtarı&quot; kutusuna yapıştır. eBay siparişlerin eklentide görünür.
          </p>
        </div>
        <button
          onClick={create}
          disabled={busy}
          className="w-full sm:w-auto min-h-10 sm:min-h-0 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium disabled:opacity-50"
        >
          {busy ? "…" : "Anahtar oluştur"}
        </button>
      </div>

      {fresh && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
          <p className="text-xs text-emerald-300 mb-2">Bu anahtar yalnız şimdi gösteriliyor — kopyala ve eklentiye yapıştır.</p>
          <div className="flex items-center gap-2">
            <code className="flex-1 text-xs text-white break-all font-mono">{fresh}</code>
            <button
              onClick={() => navigator.clipboard.writeText(fresh).then(() => alert("Kopyalandı"))}
              className="p-2.5 sm:p-2 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 flex-shrink-0"
              title="Kopyala"
            >
              <Copy className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {tokens.length > 0 && (
        <ul className="divide-y divide-slate-700/40 text-sm">
          {tokens.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-2 py-2">
              <span className="text-slate-300 min-w-0">
                {t.name ?? "Anahtar"} · {new Date(t.createdAt).toLocaleDateString("tr-TR")}
                <span className="text-slate-500">
                  {" "}· {t.lastUsedAt ? `son kullanım ${new Date(t.lastUsedAt).toLocaleString("tr-TR")}` : "hiç kullanılmadı"}
                </span>
              </span>
              <button onClick={() => revoke(t.id)} className="p-2.5 sm:p-1.5 rounded-lg text-slate-400 hover:text-red-400 flex-shrink-0" title="İptal et">
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
