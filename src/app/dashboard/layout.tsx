import "@/components/layout/panel-ebay-gunluk.css";
import "@/components/layout/panel-ebay-diger.css";
import { ThemeScript } from "@/components/layout/theme-script";
import { DashboardGate } from "./dashboard-gate";

// Sunucu bileşeni: tema betiği ilk boyamadan önce çalışsın diye burada (istemci olmayan yerde) basılır.
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ThemeScript />
      <DashboardGate>{children}</DashboardGate>
    </>
  );
}
