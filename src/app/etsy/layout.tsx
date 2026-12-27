import "@/components/layout/panel-etsy.css";
import { ThemeScript } from "@/components/layout/theme-script";
import { EtsyShell } from "./etsy-shell";

export default function EtsyLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ThemeScript />
      <EtsyShell>{children}</EtsyShell>
    </>
  );
}
