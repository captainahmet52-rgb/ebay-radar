"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import {
  LayoutDashboard, Grid3X3, Store, Package, ClipboardList, Home, Loader2,
  LogOut, Camera, Server, PlayCircle,
} from "lucide-react";
import { EtsyDataProvider, ETSY_ACCENT } from "@/components/etsy/shared";
import { LogoMark } from "@/components/logo";
import { cn } from "@/lib/utils";
import {
  DrawerBackdrop, HamburgerButton, closeOnLinkClick, drawerPanelClass, useMobileDrawer,
} from "@/components/layout/mobile-drawer";

/** Sayfa yapısı EtsyFlow'un kendi paneli (KODLAR/etsyflow-project/src/components/Sidebar.jsx) baz alındı; marka Lean Automation'a uyarlandı. */
const NAV = [
  { href: "/etsy", label: "Anasayfa", icon: LayoutDashboard, exact: true },
  { href: "/etsy/kategoriler", label: "Katalog", icon: Grid3X3 },
  { href: "/etsy/products", label: "Ürünlerim", icon: Package },
  { href: "/etsy/fotograftan-urun", label: "Fotoğraftan Ürün", icon: Camera },
  { href: "/etsy/orders", label: "Siparişlerim", icon: ClipboardList },
  { href: "/etsy/stores", label: "Mağazalarım", icon: Store },
  { href: "/etsy/vds-rehberi", label: "VDS Rehberi", icon: Server },
  { href: "/etsy/egitim", label: "Eğitim", icon: PlayCircle },
];

export default function EtsyLayout({ children }: { children: React.ReactNode }) {
  const { status, data: session } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const { open: mobileOpen, close: closeMobile, toggle: toggleMobile } = useMobileDrawer();

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace(`/login?callbackUrl=${encodeURIComponent(pathname)}`);
    }
  }, [status, router, pathname]);

  if (status !== "authenticated") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0c0a09]">
        <Loader2 className="h-8 w-8 animate-spin text-[#f1641e]" />
      </div>
    );
  }

  const email = session?.user?.email ?? "";

  const isActive = (item: (typeof NAV)[number]) =>
    item.exact ? pathname === item.href : pathname.startsWith(item.href);

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <Link href="/etsy" className="flex items-center gap-2.5 px-5 py-6 mb-2">
        <LogoMark size={32} className="flex-shrink-0" />
        <div className="leading-none">
          <p className="text-sm font-black text-[#fafaf9] flex items-center gap-1.5">
            Lean Automation
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: ETSY_ACCENT }} />
          </p>
          <p className="text-[10px] text-[#78716c] mt-1">Etsy Paneli</p>
        </div>
      </Link>

      {/* Ana Sayfa (leanautomation.pro'ya dön) */}
      <Link
        href="/"
        className="flex items-center px-5 py-2.5 text-sm font-medium text-[#78716c] hover:text-[#d6d3d1] hover:bg-[#1c1917] transition"
      >
        <Home className="mr-2.5 w-4 h-4" /> Ana Sayfa
      </Link>

      <div className="mx-5 my-2 border-t border-[#292524]" />

      {/* Navigasyon */}
      {NAV.map((item) => {
        const Icon = item.icon;
        const active = isActive(item);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "flex items-center px-5 py-2.5 text-sm font-medium w-full text-left transition",
              active
                ? "bg-[#f1641e]/10 text-[#f1641e] font-semibold border-r-2 border-[#f1641e]"
                : "text-[#a8a29e] hover:text-[#d6d3d1] hover:bg-[#1c1917]"
            )}
          >
            <Icon className="mr-2.5 w-4 h-4 flex-shrink-0" />
            {item.label}
          </Link>
        );
      })}

      <div className="flex-1" />

      {/* Kullanıcı + Çıkış */}
      <div className="px-5 py-3 border-t border-[#292524]">
        <div className="text-xs text-[#78716c] truncate mb-2">{email}</div>
        <button
          onClick={() => signOut({ callbackUrl: "/" })}
          className="flex items-center text-sm font-medium text-red-400 hover:bg-red-400/5 -mx-2 px-2 py-1.5 rounded-lg transition w-full text-left"
        >
          <LogOut className="mr-2.5 w-4 h-4" /> Çıkış Yap
        </button>
      </div>
    </div>
  );

  return (
    <EtsyDataProvider email={email || null}>
      <div className="min-h-screen bg-[#0c0a09] text-[#d6d3d1]">
        {/* Mobil üst çubuk (lg altı) */}
        <div className="lg:hidden fixed top-0 inset-x-0 h-14 z-30 flex items-center gap-2 px-2 bg-[#0c0a09]/90 backdrop-blur-xl border-b border-[#292524]">
          <HamburgerButton onClick={toggleMobile} open={mobileOpen} className="text-[#a8a29e]" />
          <LogoMark size={28} className="flex-shrink-0" />
          <p className="text-sm font-black text-[#fafaf9] flex items-center gap-1.5">
            Lean Automation
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: ETSY_ACCENT }} />
          </p>
        </div>

        <DrawerBackdrop open={mobileOpen} onClose={closeMobile} />

        {/* Sidebar: lg+ sabit, altında çekmece */}
        <aside
          onClick={closeOnLinkClick(closeMobile)}
          className={cn(
            "w-[220px] bg-[#0c0a09] border-r border-[#292524] flex-col fixed left-0 top-0 bottom-0 z-50 lg:z-40 overflow-y-auto flex",
            drawerPanelClass(mobileOpen)
          )}
        >
          {sidebarContent}
        </aside>

        {/* İçerik */}
        <main className="relative lg:ml-[220px] min-h-screen px-4 pb-6 pt-[4.5rem] sm:px-6 lg:p-8">
          <div
            className="fixed top-0 right-0 w-[45vw] h-[45vh] pointer-events-none -z-0"
            style={{ background: `radial-gradient(ellipse at top right, ${ETSY_ACCENT}14 0%, transparent 65%)` }}
          />
          <div className="relative z-10">{children}</div>
        </main>
      </div>
    </EtsyDataProvider>
  );
}
