"use client";

import {
  LayoutDashboard, Grid3X3, Store, Package, ClipboardList, Camera, Server, PlayCircle, Radar,
} from "lucide-react";
import { Suspense } from "react";
import { useSession } from "next-auth/react";
import { EtsyDataProvider } from "@/components/etsy/shared";
import { ExtensionUpdateBand } from "@/components/etsy/extension-update-band";
import { SharedStoreBar } from "@/components/layout/shared-store-bar";
import { AuthGate } from "@/components/layout/auth-gate";
import { PlatformShell, type ShellNavGroup, type ShellNavItem } from "@/components/layout/platform-shell";

const GROUPS: ShellNavGroup[] = [
  {
    label: "Çalışma alanı",
    items: [
      { href: "/etsy", label: "Genel bakış", icon: LayoutDashboard, exact: true },
      { href: "/etsy/kategoriler", label: "Ürün kataloğu", icon: Grid3X3 },
      { href: "/etsy/products", label: "Ürünlerim", icon: Package },
      { href: "/etsy/radar", label: "Etsy Radarı", icon: Radar },
    ],
  },
  {
    label: "Operasyon",
    items: [
      { href: "/etsy/fotograftan-urun", label: "Kendi Ürünlerim", icon: Camera },
      { href: "/etsy/orders", label: "Siparişlerim", icon: ClipboardList },
      { href: "/etsy/stores", label: "Mağazalarım", icon: Store },
    ],
  },
  {
    label: "Kaynaklar",
    items: [
      { href: "/etsy/vds-rehberi", label: "VDS rehberi", icon: Server },
      { href: "/etsy/egitim", label: "Eğitim merkezi", icon: PlayCircle },
    ],
  },
];

const TABS: ShellNavItem[] = [
  GROUPS[0].items[0],
  GROUPS[0].items[2],
  GROUPS[1].items[1],
  GROUPS[1].items[2],
];

export function EtsyShell({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  return (
    <AuthGate>
      <EtsyDataProvider email={session?.user?.email ?? null}>
        <PlatformShell platform="etsy" groups={GROUPS} tabs={TABS} signOutCallbackUrl="/" banner={<><SharedStoreBar panel="etsy" /><ExtensionUpdateBand /></>}>
          {/* useSearchParams kullanan sayfalar (radar, mağazalar) derlemede Suspense ister */}
          <Suspense fallback={null}>{children}</Suspense>
        </PlatformShell>
      </EtsyDataProvider>
    </AuthGate>
  );
}
