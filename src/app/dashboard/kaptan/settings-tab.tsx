"use client";

// Kaptan Paneli → Ayarlar: auto order posta kodu listeleri (US/UK), Telegram bağlama ipucu.
// Yalnız admin: eklentiler ana kaynak (ScrapingBee yedek) anahtarı + Kaptan hesapları.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, MapPin, Send, UserMinus, UserPlus, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

type Market = "US" | "UK";
interface Operator {
  id: string;
  email: string;
  telegram: boolean;
}

const card = "rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3";

function ZipEditor({ market, initial }: { market: Market; initial: string[] }) {
  const [text, setText] = useState(initial.join("\n"));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => setText(initial.join("\n")), [initial]);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const zips = text.split(/[\n,;]+/).map((z) => z.trim()).filter(Boolean);
      const r = await fetch("/api/kaptan/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ market, zips }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Kaydedilemedi");
      setText((j.zips as string[]).join("\n"));
      setMsg({ ok: true, text: `${j.zips.length} posta kodu kaydedildi${j.dropped > 0 ? ` · ${j.dropped} hatalı/tekrar satır atıldı` : ""}` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Kaydedilemedi" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">Amazon {market}</p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={6}
        placeholder={market === "US" ? "10001\n90210\n60601" : "SW1A 1AA\nM1 1AE\nB1 1AA"}
        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm font-mono focus:border-cyan-500 outline-none"
      />
      <div className="flex items-center gap-3">
        <button
          disabled={busy}
          onClick={() => void save()}
          className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-gradient-to-r from-cyan-600 to-violet-600 hover:brightness-110 disabled:opacity-50"
        >
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Kaydet
        </button>
        {msg && <p className={cn("text-xs", msg.ok ? "text-emerald-300" : "text-rose-300")}>{msg.text}</p>}
      </div>
    </div>
  );
}

function ScannerSwitch({ value, onSaved }: { value: boolean; onSaved: (v: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  async function toggle() {
    setBusy(true);
    const r = await fetch("/api/kaptan/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scannerPrimary: !value }),
    });
    setBusy(false);
    if (r.ok) onSaved(!value);
  }
  return (
    <div className={card}>
      <p className="text-sm font-bold inline-flex items-center gap-2">
        <Zap className="w-4 h-4 text-amber-300" /> Stok kontrolünü eklentiler yapsın
      </p>
      <p className="text-xs text-slate-400">
        Açıkken stok/fiyat kontrolünü VDS&apos;teki eklentiler yapar; ScrapingBee yalnız 20 saattir bakılmamış ürünler için yedek çalışır.
        İlk ay açık + ScrapingBee yedekte kalsın, sonra ScrapingBee&apos;yi kapatırız.
      </p>
      <button
        disabled={busy}
        onClick={() => void toggle()}
        className={cn(
          "inline-flex items-center gap-2 text-xs font-bold px-3 py-2 rounded-lg border disabled:opacity-50",
          value ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-200" : "bg-slate-800 border-slate-700 text-slate-300"
        )}
      >
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {value ? "Açık — eklentiler ana kaynak" : "Kapalı — ScrapingBee ana kaynak"}
      </button>
    </div>
  );
}

function Operators() {
  const [ops, setOps] = useState<Operator[] | null>(null);
  const [email, setEmail] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/admin/operators", { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (r.ok) setOps(j.operators ?? []);
    else setErr(j.error || "Liste alınamadı");
  }, []);
  useEffect(() => void load(), [load]);

  async function add() {
    setErr(null);
    const r = await fetch("/api/admin/operators", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim() }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setErr(j.error || "Eklenemedi");
    setEmail("");
    void load();
  }
  async function remove(id: string) {
    if (!window.confirm("Bu kişinin Kaptan yetkisi kaldırılsın mı?")) return;
    await fetch(`/api/admin/operators?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    void load();
  }

  return (
    <div className={card}>
      <p className="text-sm font-bold inline-flex items-center gap-2">
        <UserPlus className="w-4 h-4 text-cyan-400" /> Kaptanlar (yalnız sen görürsün)
      </p>
      <p className="text-xs text-slate-400">
        Arkadaşın önce leanautomation.pro&apos;ya normal üye olsun, sonra e-postasını buraya yaz. Kaptan para ve satıcı bilgisi görmez.
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="arkadas@ornek.com"
          className="flex-1 min-w-[200px] rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm focus:border-cyan-500 outline-none"
        />
        <button onClick={() => void add()} disabled={!email.trim()} className="text-xs font-bold px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50">
          Kaptan yap
        </button>
      </div>
      {err && <p className="text-xs text-rose-300">{err}</p>}
      <div className="divide-y divide-slate-800">
        {ops?.length === 0 && <p className="text-xs text-slate-500 py-2">Henüz Kaptan yok.</p>}
        {ops?.map((o) => (
          <div key={o.id} className="flex items-center gap-3 py-2">
            <p className="text-sm flex-1 min-w-0 truncate">{o.email}</p>
            <span className={cn("text-[11px] px-2 py-0.5 rounded-full border", o.telegram ? "text-emerald-300 border-emerald-500/30" : "text-amber-300 border-amber-500/30")}>
              {o.telegram ? "Telegram bağlı" : "Telegram bağlı değil"}
            </span>
            <button onClick={() => void remove(o.id)} className="text-slate-500 hover:text-rose-300" aria-label="Kaptan yetkisini kaldır">
              <UserMinus className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SettingsTab({ isAdmin }: { isAdmin: boolean }) {
  const [zips, setZips] = useState<Record<Market, string[]> | null>(null);
  const [scannerPrimary, setScannerPrimary] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const r = await fetch("/api/kaptan/settings", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return setErr(j.error || "Ayarlar alınamadı");
      setZips(j.zips);
      setScannerPrimary(Boolean(j.scannerPrimary));
    })();
  }, []);

  return (
    <div className="space-y-4">
      <div className={card}>
        <p className="text-sm font-bold inline-flex items-center gap-2">
          <MapPin className="w-4 h-4 text-cyan-400" /> Auto order posta kodları
        </p>
        <p className="text-xs text-slate-400">
          Bot ürünü &quot;stokta yok&quot; ya da &quot;bu adrese gönderilemiyor&quot; görürse Amazon&apos;daki &quot;Deliver to&quot; alanına bu listeden sırayla posta kodu girer.
          Her satıra bir posta kodu (en fazla 50).
        </p>
        {err && <p className="text-xs text-rose-300">{err}</p>}
        {zips ? (
          <div className="grid gap-4 md:grid-cols-2">
            <ZipEditor market="US" initial={zips.US} />
            <ZipEditor market="UK" initial={zips.UK} />
          </div>
        ) : (
          !err && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
        )}
      </div>

      <div className={card}>
        <p className="text-sm font-bold inline-flex items-center gap-2">
          <Send className="w-4 h-4 text-sky-400" /> Telegram bildirimleri
        </p>
        <p className="text-xs text-slate-400">
          Takılan sipariş, CAPTCHA&apos;ya düşen eklenti, kapanan bot gibi durumlarda Telegram&apos;dan haber alırsın.{" "}
          <Link href="/dashboard/settings" className="text-cyan-300 hover:text-white font-semibold">Ayarlar → Bildirimler</Link>&apos;den Telegram&apos;ı bağla.
        </p>
      </div>

      {isAdmin && <ScannerSwitch value={scannerPrimary} onSaved={setScannerPrimary} />}
      {isAdmin && <Operators />}
    </div>
  );
}
