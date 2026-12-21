"use client";

// ShopifyBot bölümü. Veri sağlayıcısı henüz yok; backend (mağaza bağlama/depo/sipariş API'leri) geldikçe eklenecek.

import { LayoutDashboard, Store, Warehouse, ShoppingCart, Megaphone, Clapperboard, Package, Search } from "lucide-react";
import { AuthGate } from "@/components/layout/auth-gate";
import { PlatformShell, type ShellNavItem } from "@/components/layout/platform-shell";
import { PrepBand } from "@/components/layout/prep-band";

const NAV: ShellNavItem[] = [
  { href: "/shopify", label: "Panel", icon: LayoutDashboard, exact: true },
  { href: "/shopify/stores", label: "Mağazalar", icon: Store },
  { href: "/shopify/depot", label: "Depo", icon: Warehouse },
  { href: "/shopify/products", label: "Ürünlerim", icon: Package },
  { href: "/shopify/orders", label: "Siparişler", icon: ShoppingCart },
  { href: "/shopify/meta", label: "Meta Reklamları", icon: Megaphone },
  { href: "/shopify/competitors", label: "Rakip Reklamlar", icon: Search },
  { href: "/shopify/videos", label: "Videolar", icon: Clapperboard },
];

export function ShopifyShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthGate>
      <PlatformShell
        platform="shopify"
        groups={[{ items: NAV }]}
        tabs={[NAV[0], NAV[3], NAV[4], NAV[1]]}
        banner={<PrepBand platform="Shopify" />}
        darkIsland
      >
        {children}
      </PlatformShell>
    </AuthGate>
  );
}
