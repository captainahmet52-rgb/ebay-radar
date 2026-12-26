"use client";

// "Ürünler hangi konumdan listelensin?" — mağaza başına TR / US ilan konumu.
// Yalnız SONRAKİ ilanları etkiler; kargo/iade/ödeme politikaları değişmez (ürün her zaman Amazon ABD'den çıkar).
import { useState } from "react";
import { MapPin, FlaskConical, AlertTriangle, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, formatDate } from "@/lib/utils";
import type { ShipFrom, ShipFromMode } from "@/lib/ebay/ship-from";

export interface ShipFromInfo {
  mode: ShipFromMode;
  canListFromUs: boolean | null;
  /** Şu an ilanların açıldığı konum */
  current: ShipFrom;
  testedAt: string | null;
  testResult: string | null;
  trLocationReady: boolean;
  ownAddress: { addressLine1?: string; city: string; stateOrProvince: string; postalCode: string; country: string } | null;
  ownReady: boolean;
}

const MODES: Array<{ value: ShipFromMode; label: string }> = [
  { value: "auto", label: "Otomatik" },
  { value: "us", label: "Amerika" },
  { value: "tr", label: "Türkiye" },
  { value: "own", label: "Kendi adresim" },
];

const DAY_MS = 24 * 3600 * 1000;

export function ShipFromSection({ id, info, onChanged }: { id: string; info: ShipFromInfo; onChanged: () => void }) {
  const [busy, setBusy] = useState<"mode" | "test" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [address, setAddress] = useState({ addressLine1: info.ownAddress?.addressLine1 ?? "", city: info.ownAddress?.city ?? "", stateOrProvince: info.ownAddress?.stateOrProvince ?? "", postalCode: info.ownAddress?.postalCode ?? "" });
  const [editing, setEditing] = useState(false);
  const testedToday = info.testedAt !== null && Date.now() - new Date(info.testedAt).getTime() < DAY_MS;
  const usUnverified = info.canListFromUs !== true;

  async function setMode(mode: ShipFromMode) {
    if (mode === info.mode) return;
    if (mode === "own" && !info.ownReady) {
      setEditing(true);
      setMsg(null);
      return;
    }
    setEditing(false);
    setBusy("mode");
    setMsg(null);
    try {
      const res = await fetch(`/api/ebay/accounts/${id}/ship-from`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Kaydedilemedi");
      onChanged();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setBusy(null);
    }
  }

  async function runTest() {
    setBusy("test");
    setMsg(null);
    try {
      const res = await fetch(`/api/ebay/accounts/${id}/ship-from/test`, { method: "POST" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok && res.status !== 429) throw new Error(j.error ?? "Test çalıştırılamadı");
      setMsg(j.message ?? j.error ?? null);
      onChanged();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Test çalıştırılamadı");
    } finally {
      setBusy(null);
    }
  }

  async function saveAddress() {
    setBusy("mode");
    setMsg(null);
    try {
      const res = await fetch(`/api/ebay/accounts/${id}/own-address`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(address),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Kaydedilemedi");
      setEditing(false);
      onChanged();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-xl bg-slate-800/40 border border-slate-700/40 p-3 space-y-2">
      <p className="text-sm font-semibold text-white flex items-center gap-1.5">
        <MapPin className="h-4 w-4 text-violet-400" /> Ürünler hangi konumdan listelensin?
      </p>

      <div role="radiogroup" aria-label="İlan konumu" className="flex flex-wrap w-full sm:inline-flex sm:w-auto rounded-lg bg-slate-900/60 border border-slate-700/50 p-0.5">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={info.mode === m.value}
            disabled={busy !== null}
            onClick={() => setMode(m.value)}
            className={cn(
              "flex-1 sm:flex-none px-3 py-2 sm:py-1 text-xs font-medium rounded-md transition-colors disabled:opacity-60",
              info.mode === m.value ? "bg-violet-600 text-white shadow shadow-violet-500/30" : "text-slate-400 hover:text-white"
            )}
          >
            {m.label}
          </button>
        ))}
      </div>

      <p className="text-xs text-slate-300">
        Şu an kullanılan:{" "}
        <span className={cn("font-semibold", info.current === "US" ? "text-emerald-300" : "text-violet-300")}>
          {info.current === "US" ? "US (Amerika)" : info.current === "OWN" ? `Kendi adresin (${info.ownAddress?.city ?? ""}${info.ownAddress?.stateOrProvince ? `, ${info.ownAddress.stateOrProvince}` : ""})` : "TR (Türkiye)"}
        </span>
        {info.mode === "auto" && <span className="text-slate-500"> — otomatik: hesabın Amerika&apos;da kayıtlıysa Amerika, değilse Türkiye</span>}
      </p>

      {info.mode === "us" && usUnverified && (
        <div className="flex items-start gap-1.5 text-xs text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
          <span>
            Amerika konumu henüz doğrulanmadı. eBay ilanı reddedebilir ya da yanlış konum olarak sayabilir. Önce aşağıdaki testi çalıştırman önerilir.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={runTest} loading={busy === "test"} disabled={busy !== null || testedToday}>
          <FlaskConical className="h-3.5 w-3.5" /> Amerika çıkışlı listelemeyi dene
        </Button>
        {testedToday && <span className="text-[11px] text-slate-500">Test günde 1 kez yapılabilir.</span>}
      </div>

      {(editing || (info.mode === "own" && !info.ownReady)) && <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {([ ["addressLine1", "Açık adres (isteğe bağlı)"], ["city", "Şehir"], ["stateOrProvince", "Eyalet / bölge"], ["postalCode", "Posta kodu"] ] as const).map(([key, label]) => (
          <label key={key} className="text-xs text-slate-300 space-y-1">
            {label}
            <input value={address[key]} onChange={(e) => setAddress((v) => ({ ...v, [key]: e.target.value }))} className="w-full min-w-0 rounded-md border border-slate-600 bg-slate-900 px-2 py-2 text-sm text-white" />
          </label>
        ))}
        <div className="col-span-full flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)} className="whitespace-nowrap">Vazgeç</Button>
          <Button size="sm" onClick={saveAddress} loading={busy === "mode"} className="whitespace-nowrap">Adresi kaydet</Button>
        </div>
      </div>}
      {info.mode === "own" && info.ownReady && !editing && <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Adresi değiştir</Button>}
      {(editing || info.mode === "own") && <p className="text-[11px] text-slate-400">Yalnız gerçek adresini yaz. İlanda şehir ve eyalet görünür. Yeni ilanlara uygulanır, yayındaki ilanlar kendiliğinden taşınmaz.</p>}
      {(info.testResult || info.testedAt) && (
        <p className="text-xs text-slate-300">
          {info.testedAt ? `Son test (${formatDate(info.testedAt)}): ` : ""}
          {info.testResult ?? "—"}
        </p>
      )}
      {msg && <p className="text-xs text-slate-300">{msg}</p>}

      <div className="flex items-start gap-1.5 rounded-lg bg-slate-900/40 border border-slate-700/40 p-2 text-[11px] leading-relaxed text-slate-400">
        <Info className="h-3.5 w-3.5 mt-0.5 flex-shrink-0 text-violet-400" />
        <span>
          Amerika&apos;da kayıtlı hesap otomatik algılanır ve Amerika konumlu listelenir. Türkiye&apos;den açılan hesaplar TR konumlu listelenir; Amerika konumu için eBay&apos;in ara depo belgeni (ya da ABD şirketini)
          onaylaması gerekir. Onay gelince &apos;Amerika çıkışlı listelemeyi dene&apos;ye bas; test geçerse yeni ilanlar Amerika konumlu
          açılır. Ürünler her durumda Amazon ABD&apos;den gönderilir; kargo politikan değişmez. Yayındaki ilanlar kendiliğinden taşınmaz.
        </span>
      </div>
    </div>
  );
}
