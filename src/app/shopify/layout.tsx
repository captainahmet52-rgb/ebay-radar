import { ThemeScript } from "@/components/layout/theme-script";
import { ShopifyShell } from "./shopify-shell";

export default function ShopifyLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ThemeScript />
      <ShopifyShell>{children}</ShopifyShell>
    </>
  );
}
