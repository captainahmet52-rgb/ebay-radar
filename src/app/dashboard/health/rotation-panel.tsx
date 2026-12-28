"use client";

import { useState } from "react";
import { Play, RotateCw } from "lucide-react";
import type { HealthDetail } from "./types";
import { formatDate } from "./types";

const PER_DAY_CHOICES = [0, 1, 2, 3, 5, 10];
const MIN_AGE_CHOICES = [7, 10, 15, 21, 30, 45, 60, 90];
const HOUR_MS = 3_600_000;

interface Props {
  accountId: string;
  rotation: HealthDetail["rotation"];
  disabled: boolean;
  onChanged: () => void;
}

const chip = (active: boolean) =>
  `px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
    active
      ? "bg-violet-600 border-violet-500 text-white"
      : "bg-slate-800/60 border-slate-700 text-slate-300 hover:border-violet-500/50"
  }`;

export function RotationPanel({ accountId, rotation, disabled, onChanged }: Props) {
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const lastRun = rotation.lastRunAt ? new Date(rotation.lastRunAt).getTime() : 0;
  const waitMin = Math.max(0, Math.ceil((lastRun + HOUR_MS - Date.now()) / 60_000));

  async function save(body: { rotationPerDay?: number; rotationMinAgeDays?: number }) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/health/${accountId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setNotice(j.error ?? "Kaydedilemedi.");
      else onChanged();
    } catch {
      setNotice("Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  }

  async function runNow() {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/health/${accountId}/run`, { method: "POST" });
      const j = await res.json().catch(() => ({}));
      setNotice(res.ok ? "Sıraya alındı — birkaç dakika içinde sonuç burada görünür." : (j.error ?? "Başlatılamadı."));
    } catch {
      setNotice("Başlatılamadı.");
    } finally {
      setBusy(false);
    }
  }

  function applyCustom() {
    const n = Number(custom);
    if (!Number.isInteger(n) || n < 7 || n > 365) {
      setNotice("Özel gün 7 ile 365 arasında olmalı.");
      return;
    }
    setCustom("");
    void save({ rotationMinAgeDays: n });
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-slate-300 mb-2">Günde kaç ölü ilan kapatılsın?</p>
        <div className="flex flex-wrap gap-2">
          {PER_DAY_CHOICES.map((n) => (
            <button
              key={n}
              disabled={busy || disabled}
              onClick={() => save({ rotationPerDay: n })}
              className={chip(rotation.perDay === n)}
            >
              {n === 0 ? "Kapalı" : `${n} / gün`}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="text-sm text-slate-300 mb-2">İlan en az kaç günlük olsun?</p>
        <div className="flex flex-wrap items-center gap-2">
          {MIN_AGE_CHOICES.map((d) => (
            <button
              key={d}
              disabled={busy || disabled}
              onClick={() => save({ rotationMinAgeDays: d })}
              className={chip(rotation.minAgeDays === d)}
            >
              {d} gün
            </button>
          ))}
          <input
            value={custom}
            onChange={(e) => setCustom(e.target.value.replace(/\D/g, "").slice(0, 3))}
            placeholder="Özel"
            inputMode="numeric"
            className="w-20 rounded-lg bg-slate-800/60 border border-slate-700 px-2 py-1.5 text-xs text-white"
          />
          <button onClick={applyCustom} disabled={busy || disabled || !custom} className={chip(false)}>
            Uygula
          </button>
        </div>
        {!MIN_AGE_CHOICES.includes(rotation.minAgeDays) && (
          <p className="text-xs text-slate-400 mt-2">Şu an özel değer: {rotation.minAgeDays} gün</p>
        )}
      </div>

      <p className="text-xs text-slate-500">
        Güvenlik: yalnız {rotation.floor} aktif ilanın üstündeki fazlalık kapatılır (şu an {rotation.activeCount} aktif ilanın var).{" "}
        {rotation.limitKnown
          ? "Bu sayı, eBay limitinin yettiği ilan sayısının yarısıdır."
          : "eBay limitin henüz okunmadığı için bu sayı sabittir."} İzleyicisi olan ilan kapatılmaz; önce tedavi edilir.
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={runNow}
          disabled={busy || disabled || waitMin > 0}
          className="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 min-h-10 sm:min-h-0 text-sm font-medium bg-violet-600 text-white disabled:opacity-40 hover:bg-violet-500 transition"
          title="Saatte en fazla bir kez"
        >
          <Play className="h-4 w-4" />
          {waitMin > 0 ? `Şimdi çalıştır (${waitMin} dk sonra)` : "Şimdi çalıştır"}
        </button>
        {notice && <span className="text-xs text-amber-300">{notice}</span>}
      </div>

      <div className="rounded-xl bg-slate-800/40 border border-slate-700/50 p-3 text-xs text-slate-300">
        <p className="flex items-center gap-1.5 text-slate-400">
          <RotateCw className="h-3.5 w-3.5" /> Son çalışma: {formatDate(rotation.lastRunAt)}
        </p>
        <p className="mt-1 text-slate-200">{rotation.lastResult ?? "Henüz çalışmadı."}</p>
      </div>
    </div>
  );
}
