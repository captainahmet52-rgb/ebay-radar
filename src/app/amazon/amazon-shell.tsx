"use client";

import { LayoutDashboard, Store, Package, ShoppingCart, Upload, Crown, ShieldCheck } from "lucide-react";
import { useSession } from "next-auth/react";
import { AuthGate } from "@/components/layout/auth-gate";
import { PlatformShell, type ShellNavItem } from "@/components/layout/platform-shell";
import { PrepBand } from "@/components/layout/prep-band";

// AmazonBot müşteri menüsü: radar/depo YOK (admin'e ait)
const NAV: ShellNavItem[] = [
  { href: "/amazon", label: "Panel", icon: LayoutDashboard, exact: true },
  { href: "/amazon/stores", label: "Mağazalarım", icon: Store },
  { href: "/amazon/products", label: "Ürünler", icon: Package },
  { href: "/amazon/orders", label: "Siparişler", icon: ShoppingCart },
  { href: "/amazon/auto-upload", label: "Oto Yükleme", icon: Upload },
  { href: "/amazon/pricing", label: "Paketler", icon: Crown },
];

export function AmazonShell({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  const roleItems: ShellNavItem[] =
    session?.user?.role === "admin" ? [{ href: "/admin/amazon", label: "Admin Panel", icon: ShieldCheck, role: "admin" }] : [];
  return (
    <AuthGate>
      <PlatformShell
        platform="amazon"
        groups={[{ items: NAV }]}
        roleItems={roleItems}
        tabs={[NAV[0], NAV[2], NAV[3], NAV[1]]}
        banner={<PrepBand platform="Amazon" />}
        darkIsland
      >
        {children}
      </PlatformShell>
    </AuthGate>
  );
}
