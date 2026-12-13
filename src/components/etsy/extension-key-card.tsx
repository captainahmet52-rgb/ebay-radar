"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { KeyRound, Copy, Check, Loader2, RefreshCw } from "lucide-react";

interface KeyInfo {
  keyHint: string;
  createdAt: string;
  lastUsedAt: string | null;
}

const COPY_RESET_MS = 2000;

function fmt(iso: string | null): string {
  if (!iso) return "henüz kullanılmadı";
  return new Date(iso).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });
}

/**
 * Eklenti anahtarı: eklenti siparişleri bu anahtarla gönderir. Anahtar yalnız üretildiği an
 * gösterilir; sonra sadece son 4 karakteri görünür. Yenisi üretilince eskisi çalışmaz.
 */
export function ExtensionKeyCard({ showGuideLink = true }: { showGuideLink?: boolean }) {
  const [info, setInfo] = useState<KeyInfo | null | undefined>(undefined);
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/etsy/extension-key", { cache: "no-store" }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { key?: KeyInfo | null; error?: string } | null;
    if (!res?.ok) return setError(body?.error ?? "Anahtar bilgisi alınamadı");
    setInfo(body?.key ?? null);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function generate() {
    if (info && !window.confirm("Yeni anahtar üretilince eski anahtar çalışmaz; eklentiye yenisini girmen gerekir. Devam?")) return;
    setBusy(true);
    setError("");
    const res = await fetch("/api/etsy/extension-key", { method: "POST" }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { key?: string; error?: string } | null;
    setBusy(false);
    if (!res?.ok || !body?.key) return setError(body?.error ?? "Anahtar üretilemedi");
    setFresh(body.key);
    void load();
  }

  function copy() {
    if (!fresh) return;
    void navigator.clipboard.writeText(fresh);
    setCopied(true);
    setTimeout(() => setCopied(false), COPY_RESET_MS);
  }

  return (
    <div className="bg-[#1c1917] border border-[#f1641e]/30 rounded-xl p-4 sm:p-5 mb-6">
      <div className="flex items-center gap-2 mb-1">
        <KeyRound className="w-4 h-4 text-[#f1641e]" />
        <h3 className="text-sm font-bold text-[#f5f5f4]">Eklenti anahtarı</h3>
      </div>
      <p className="text-xs text-[#a8a29e] mb-3 leading-relaxed">
        Eklenti siparişlerini bu anahtarla gönderir; anahtarı olmayan kimse senin adına sipariş ekleyemez. Tüm
        mağazaların için tek anahtar yeter. Eklentide &quot;Lean anahtarı&quot; kutusuna yapıştır.
        {showGuideLink && (
          <>
            {" "}
            <Link href="/etsy/vds-rehberi" className="text-[#ff8a50] hover:underline">VDS kurulum rehberi →</Link>
          </>
        )}
      </p>

      {fresh && (
        <div className="bg-[#0c0a09] border border-green-500/30 rounded-lg p-3 mb-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="font-mono text-sm text-green-300 break-all">{fresh}</span>
            <button onClick={copy} className="shrink-0 self-start px-2.5 py-2 sm:py-1 rounded-lg text-xs font-semibold border border-[#44403c] text-[#a8a29e] hover:text-white flex items-center gap-1">
              {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copied ? "Kopyalandı" : "Kopyala"}
            </button>
          </div>
          <p className="text-[11px] text-amber-300 mt-2">Bu anahtar sadece şimdi görünür. Kopyalayıp eklentiye gir; kimseyle paylaşma.</p>
        </div>
      )}

      {info === undefined && !error && <p className="text-xs text-[#78716c]">Yükleniyor…</p>}
      {info && !fresh && (
        <p className="text-xs text-[#a8a29e] mb-3">
          Aktif anahtar: <span className="font-mono text-[#d6d3d1] break-all">lak_…{info.keyHint}</span> · son kullanım: {fmt(info.lastUsedAt)}
        </p>
      )}
      {error && <p className="text-xs text-red-400 mb-3">{error}</p>}

      {info !== undefined && (
        <button
          onClick={() => void generate()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2.5 sm:py-2 rounded-lg bg-[#f1641e] text-[#0c0a09] hover:opacity-90 disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : info ? <RefreshCw className="w-3.5 h-3.5" /> : <KeyRound className="w-3.5 h-3.5" />}
          {info ? "Yeni anahtar üret" : "Anahtar oluştur"}
        </button>
      )}
    </div>
  );
}
