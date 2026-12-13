"use client";

// "Alarm kur": numaraya hızlı hatırlatma (Telegram'a gelir). Hazır zamanlar; İstanbul saatiyle hesaplanır.
import { useState } from "react";
import { BellPlus, Loader2 } from "lucide-react";
import { GHOST_BTN } from "../_components/ui";
import { errText, requestJson } from "../_components/client";
import { istanbulDayIndex, istanbulInstant } from "@/lib/partner/reminders-core";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const VOWELS = "aeıioöuü";
const BACK_ROUNDED = "ou";
const FRONT_ROUNDED = "öü";

/** "Ali" → "Ali'yi", "Ahmet" → "Ahmet'i", "Kaan" → "Kaan'ı" (Türkçe belirtme hâli, yaklaşık). */
export function accusative(name: string): string {
  const clean = name.trim() || "Numara";
  const lower = clean.toLocaleLowerCase("tr-TR");
  let lastVowel = "";
  for (const ch of lower) if (VOWELS.includes(ch)) lastVowel = ch;
  let suffix = "i";
  if ("aı".includes(lastVowel) && lastVowel) suffix = "ı";
  else if (BACK_ROUNDED.includes(lastVowel) && lastVowel) suffix = "u";
  else if (FRONT_ROUNDED.includes(lastVowel) && lastVowel) suffix = "ü";
  const endsWithVowel = VOWELS.includes(lower.slice(-1));
  return `${clean}'${endsWithVowel ? "y" : ""}${suffix}`;
}

interface Preset {
  label: string;
  at: Date;
}

function buildPresets(now: Date): Preset[] {
  const today = istanbulDayIndex(now);
  const list: Preset[] = [{ label: "1 saat sonra", at: new Date(now.getTime() + HOUR_MS) }];
  const tonight = istanbulInstant(today, "20:00");
  if (tonight.getTime() > now.getTime() + 5 * 60_000) list.push({ label: "Bu akşam 20:00", at: tonight });
  list.push(
    { label: "Yarın 10:00", at: istanbulInstant(today + 1, "10:00") },
    { label: "2 gün sonra 11:00", at: istanbulInstant(today + 2, "11:00") },
    { label: "1 hafta sonra", at: new Date(now.getTime() + 7 * DAY_MS) }
  );
  return list;
}

export function AlarmForm({ leadId, leadName, onDone }: { leadId: string; leadName: string | null; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [okText, setOkText] = useState<string | null>(null);
  const presets = buildPresets(new Date());

  async function create(p: Preset) {
    setBusy(p.label);
    setErr(null);
    try {
      await requestJson("/api/partner/reminders", "POST", {
        title: `${accusative(leadName ?? "")} ara`,
        leadId,
        repeat: "once",
        runAt: p.at.toISOString(),
      });
      setOkText(`Alarm kuruldu: ${p.label}`);
      onDone();
    } catch (e) {
      setErr(errText(e, "Alarm kurulamadı"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-lg border border-slate-700/60 bg-slate-950/40 p-3 space-y-2">
      <p className="text-xs font-bold uppercase tracking-wide text-slate-400 inline-flex items-center gap-1.5">
        <BellPlus className="w-3.5 h-3.5" /> Ne zaman hatırlatalım?
      </p>
      <div className="flex flex-wrap gap-2">
        {presets.map((p) => (
          <button key={p.label} type="button" disabled={busy !== null} onClick={() => void create(p)} className={GHOST_BTN}>
            {busy === p.label ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            {p.label}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-slate-500">Hatırlatma Telegram&apos;a gelir. Başka bir zaman için Takvim sekmesini kullan.</p>
      {okText && <p className="text-xs text-emerald-300">{okText}</p>}
      {err && <p className="text-xs text-rose-300">{err}</p>}
    </div>
  );
}
