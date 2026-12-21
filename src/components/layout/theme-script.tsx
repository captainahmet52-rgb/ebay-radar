// Sunucu bileşeni: ilk boyamadan önce tema özniteliğini <html> üzerine yazar (parlama olmasın).
// Anahtar ve değerler theme.tsx ile aynı: "light" | "dark", yoksa "Sistem" (cihaz ayarı).
const NO_FLASH = `(function(){var t=null;try{t=localStorage.getItem('lean-theme')}catch(e){}if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light';document.documentElement.setAttribute('data-theme',t)})()`;

export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: NO_FLASH }} />;
}
