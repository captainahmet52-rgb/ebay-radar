"use client";

import { useEffect, useSyncExternalStore } from "react";
import { parseSkin, SKINS, skinTheme, type Skin } from "@/components/layout/skin";

export const SKIN_LABEL: Record<Skin, string> = { deniz: "Deniz", renkli: "Renkli", vitrin: "Vitrin" };

const SKIN_KEY = "lean-skin";
const LEGACY_KEY = "lean-theme";
const CHANGE_EVENT = "lean-theme-change";

function readSkin(): Skin {
  try { return parseSkin(localStorage.getItem(SKIN_KEY), localStorage.getItem(LEGACY_KEY)); }
  catch { return "renkli"; }
}

function applySkin(skin: Skin, animate: boolean) {
  const root = document.documentElement;
  const theme = skinTheme(skin);
  let reduce = false;
  try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch {}
  if (animate && !reduce && root.getAttribute("data-tasarim") !== skin) {
    root.classList.add("ln-tx");
    window.setTimeout(() => root.classList.remove("ln-tx"), 280);
  }
  root.setAttribute("data-tasarim", skin);
  root.setAttribute("data-theme", theme);
}

export function setSkin(skin: Skin) {
  try { localStorage.setItem(SKIN_KEY, skin); } catch {}
  applySkin(skin, true);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === SKIN_KEY || e.key === LEGACY_KEY || e.key === null) {
      applySkin(readSkin(), true);
      onChange();
    }
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => { window.removeEventListener(CHANGE_EVENT, onChange); window.removeEventListener("storage", onStorage); };
}

export function useSkin(): Skin {
  return useSyncExternalStore(subscribe, readSkin, () => "renkli");
}

export function useEnsureTheme() {
  useEffect(() => { applySkin(readSkin(), false); }, []);
}

export function SkinBar() {
  const skin = useSkin();
  return <div className="ln-skins" role="group" aria-label="Tasarım seç">
    {SKINS.map((item, index) => <button key={item} type="button" aria-pressed={skin === item} onClick={() => setSkin(item)}>{index + 1}. {SKIN_LABEL[item]}</button>)}
  </div>;
}

const HINT: Record<Skin, string> = { deniz: "Koyu mor deniz altı görünümü.", renkli: "Açık zemin, renkli kutular.", vitrin: "Ürün ortada, renkli zemin." };

export function SkinSegment() {
  const skin = useSkin();
  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = SKINS[(index + step + SKINS.length) % SKINS.length];
    setSkin(next);
    (e.currentTarget.parentElement?.children[SKINS.indexOf(next)] as HTMLElement | undefined)?.focus();
  };
  return <div><div className="ln-seg" role="radiogroup" aria-labelledby="ln-theme-label">
    {SKINS.map((item, index) => <button key={item} type="button" role="radio" aria-checked={skin === item} tabIndex={skin === item ? 0 : -1} onClick={() => setSkin(item)} onKeyDown={(e) => onKeyDown(e, index)}>{SKIN_LABEL[item]}</button>)}
  </div><p className="ln-hint mt-3" aria-live="polite">{HINT[skin]}</p></div>;
}
