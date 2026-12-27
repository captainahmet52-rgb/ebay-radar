// Panel tasarımı seçimi: saf kısım. İlk boya betiği parseSkin ile aynı seçimi yapmalı.
export type Skin = "deniz" | "renkli" | "vitrin";
export const SKINS: readonly Skin[] = ["deniz", "renkli", "vitrin"];

export function parseSkin(saved: string | null, legacy: string | null): Skin {
  if (saved === "deniz" || saved === "renkli" || saved === "vitrin") return saved;
  return legacy === "dark" ? "deniz" : "renkli";
}

export function skinTheme(skin: Skin): "light" | "dark" {
  return skin === "deniz" ? "dark" : "light";
}

export const SKIN_SCRIPT = `(function(){var s=null,l=null;try{s=localStorage.getItem('lean-skin');l=localStorage.getItem('lean-theme')}catch(e){}if(s!=='deniz'&&s!=='renkli'&&s!=='vitrin')s=l==='dark'?'deniz':'renkli';var t=s==='deniz'?'dark':'light';var r=document.documentElement;r.setAttribute('data-tasarim',s);r.setAttribute('data-theme',t)})()`;
