import { SKIN_SCRIPT } from "@/components/layout/skin";

// İlk boyamada tasarım ve tema özniteliklerini ayarlar.

export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: SKIN_SCRIPT }} />;
}
