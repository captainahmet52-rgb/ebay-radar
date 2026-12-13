"use client";

// Partner → Not Defteri: yalnız sen görürsün. Elle Kaydet + yazmayı bırakınca otomatik kayıt.
import { useCallback, useEffect, useState } from "react";
import { Loader2, Lock, Save } from "lucide-react";
import { cn } from "@/lib/utils";
import { CARD, GRADIENT_BTN, INPUT } from "../_components/ui";
import { errText, requestJson } from "../_components/client";

const MAX_NOTES = 20_000;
const AUTOSAVE_MS = 2_000;

type SaveState = "idle" | "saving" | "saved" | "error";

function timeText(d: Date): string {
  return d.toLocaleTimeString("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" });
}

export default function PartnerNotesPage() {
  const [text, setText] = useState("");
  const [saved, setSaved] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [state, setState] = useState<SaveState>("idle");
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);

  useEffect(() => {
    requestJson<{ notes?: string | null }>("/api/partner/settings")
      .then((s) => {
        const notes = s.notes ?? "";
        setText(notes);
        setSaved(notes);
        setLoaded(true);
      })
      .catch((e) => setLoadErr(errText(e, "Notlar yüklenemedi")));
  }, []);

  const save = useCallback(async (value: string) => {
    setState("saving");
    setSaveErr(null);
    try {
      await requestJson("/api/partner/settings", "PATCH", { notes: value });
      setSaved(value);
      setLastSavedAt(new Date());
      setState("saved");
    } catch (e) {
      setSaveErr(errText(e, "Kaydedilemedi"));
      setState("error");
    }
  }, []);

  // Yazmayı bıraktıktan 2 sn sonra otomatik kaydet (hata olduysa tekrar denemez: kullanıcı Kaydet'e basar)
  useEffect(() => {
    if (!loaded || text === saved || state === "error") return;
    const t = setTimeout(() => void save(text), AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [text, saved, loaded, state, save]);

  const dirty = loaded && text !== saved;

  if (loadErr) return <p className="text-sm text-rose-300">{loadErr}</p>;
  if (!loaded) {
    return (
      <p className="text-sm text-slate-400 inline-flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
      </p>
    );
  }

  return (
    <div className={cn(CARD, "space-y-3")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-black uppercase tracking-wide text-slate-300 inline-flex items-center gap-2">
          <Lock className="w-4 h-4 text-fuchsia-400" /> Özel not defterim
        </h2>
        <p className="text-xs text-slate-500">Bu notları yalnız sen görürsün.</p>
      </div>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (state === "error" || state === "saved") setState("idle");
        }}
        maxLength={MAX_NOTES}
        rows={16}
        placeholder="Müşteri notları, fikirler, yapılacaklar…"
        className={cn(INPUT, "resize-y min-h-[240px]")}
        aria-label="Not defteri"
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500" aria-live="polite">
          {state === "saving" && "Kaydediliyor…"}
          {state !== "saving" && dirty && "Kaydedilmedi — birazdan otomatik kaydedilir"}
          {state !== "saving" && !dirty && lastSavedAt && `Son kayıt: ${timeText(lastSavedAt)}`}
          {state !== "saving" && !dirty && !lastSavedAt && "Değişiklik yok"}
          {" · "}
          {text.length}/{MAX_NOTES}
        </p>
        <div className="flex items-center gap-3">
          {saveErr && <span className="text-xs text-rose-300">{saveErr}</span>}
          <button onClick={() => void save(text)} disabled={state === "saving" || !dirty} className={GRADIENT_BTN}>
            {state === "saving" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Kaydet
          </button>
        </div>
      </div>
    </div>
  );
}
