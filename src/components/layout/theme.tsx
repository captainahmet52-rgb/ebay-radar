"use client";

// Tema tercihi: Sistem / Aydınlık / Karanlık. Tek kaynak localStorage("lean-theme"),
// <html data-theme> öznitelik olarak yazılır. Üst çubuk düğmesi ve Ayarlar > Görünüm aynı
// depoyu okur, bu yüzden her zaman eşitlenir (sekmeler arası dahil: storage olayı).

import { useEffect, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

export type ThemePref = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const THEME_KEY = "lean-theme";
const CHANGE_EVENT = "lean-theme-change";
const DARK_QUERY = "(prefers-color-scheme: dark)";
const THEME_PREFS: readonly ThemePref[] = ["system", "light", "dark"];

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function resolve(pref: ThemePref): ResolvedTheme {
  if (pref !== "system") return pref;
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

function applyTheme(pref: ThemePref, animate: boolean) {
  const root = document.documentElement;
  const next = resolve(pref);
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (animate && !reduce && root.getAttribute("data-theme") !== next) {
    root.classList.add("ln-tx");
    window.setTimeout(() => root.classList.remove("ln-tx"), 280);
  }
  root.setAttribute("data-theme", next);
}

export function setThemePref(pref: ThemePref) {
  try {
    if (pref === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, pref);
  } catch {
    // depolama kapalı: tercih yalnız bu oturumda geçerli
  }
  applyTheme(pref, true);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(DARK_QUERY);
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_KEY || e.key === null) {
      applyTheme(readPref(), true);
      onChange();
    }
  };
  const onMedia = () => {
    if (readPref() === "system") applyTheme("system", true);
    onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  mql.addEventListener("change", onMedia);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
    mql.removeEventListener("change", onMedia);
  };
}

export function useThemePref(): ThemePref {
  return useSyncExternalStore(subscribe, readPref, () => "system");
}

export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(
    subscribe,
    () => resolve(readPref()),
    () => "light"
  );
}

/** Betik çalışmadıysa (ör. istemci tarafı geçiş) özniteliği hidrasyondan sonra garanti eder. */
export function useEnsureTheme() {
  useEffect(() => {
    applyTheme(readPref(), false);
  }, []);
}

/** Üst çubuk düğmesi: aydınlık <-> karanlık. Sistem tercihi, ilk dokunuşta açık seçime döner. */
export function ThemeToggle({ className }: { className?: string }) {
  const resolved = useResolvedTheme();
  const isDark = resolved === "dark";
  return (
    <button
      type="button"
      onClick={() => setThemePref(isDark ? "light" : "dark")}
      aria-pressed={isDark}
      aria-label={isDark ? "Aydınlık moda geç" : "Karanlık moda geç"}
      className={cn("ln-iconbtn", className)}
    >
      <Moon className="ln-ic-moon" aria-hidden="true" />
      <Sun className="ln-ic-sun" aria-hidden="true" />
    </button>
  );
}

const SEG_LABELS: Record<ThemePref, string> = { system: "Sistem", light: "Aydınlık", dark: "Karanlık" };

/** Ayarlar > Görünüm: radyo grubu, ok tuşlarıyla gezilir. */
export function ThemeSegment() {
  const pref = useThemePref();
  const resolved = useResolvedTheme();

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = THEME_PREFS[(index + step + THEME_PREFS.length) % THEME_PREFS.length];
    setThemePref(next);
    (e.currentTarget.parentElement?.children[THEME_PREFS.indexOf(next)] as HTMLElement | undefined)?.focus();
  };

  return (
    <div>
      <div className="ln-seg" role="radiogroup" aria-labelledby="ln-theme-label">
        {THEME_PREFS.map((p, i) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={pref === p}
            tabIndex={pref === p ? 0 : -1}
            onClick={() => setThemePref(p)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {SEG_LABELS[p]}
          </button>
        ))}
      </div>
      <p className="ln-hint mt-3" aria-live="polite">
        {pref === "system"
          ? `Sistem: cihazının ayarını izler. Şu an: ${resolved === "dark" ? "karanlık" : "aydınlık"}.`
          : pref === "light"
            ? "Aydınlık tema seçili."
            : "Karanlık tema seçili."}
      </p>
    </div>
  );
}
