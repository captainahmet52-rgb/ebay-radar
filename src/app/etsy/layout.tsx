"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import {
  LayoutDashboard, Grid3X3, Store, Package, ClipboardList, ArrowUpRight, Loader2,
  LogOut, Camera, Server, PlayCircle, ChevronRight,
} from "lucide-react";
import { EtsyDataProvider } from "@/components/etsy/shared";
import { LogoMark } from "@/components/logo";
import { cn } from "@/lib/utils";
import {
  DrawerBackdrop, HamburgerButton, closeOnLinkClick, drawerPanelClass, useMobileDrawer,
} from "@/components/layout/mobile-drawer";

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
        <Loader2 className="h-8 w-8 animate-spin text-orange-500" />
      </div>
    );
  }

  const email = session?.user?.email ?? "";

  const isActive = (item: (typeof NAV)[number]) =>
    item.exact ? pathname === item.href : pathname.startsWith(item.href);

  const sidebarContent = (
    <div className="flex h-full flex-col px-3 py-5">
      <Link href="/etsy" className="mb-8 flex items-center gap-3 rounded-xl px-3 py-2 focus-visible:outline-2 focus-visible:outline-orange-400">
        <LogoMark size={38} className="shrink-0" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold tracking-tight text-stone-50">Lean Automation</p>
          <p className="mt-0.5 text-xs font-medium text-orange-400">Etsy çalışma alanı</p>
        </div>
      </Link>

      <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-stone-500">Çalışma alanı</p>
      <nav aria-label="Etsy paneli" className="space-y-1">
      {NAV.map((item) => {
        const Icon = item.icon;
        const active = isActive(item);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-orange-400",
              active
                ? "bg-orange-500/15 text-orange-300"
                : "text-stone-400 hover:bg-white/5 hover:text-stone-100"
            )}
            aria-current={active ? "page" : undefined}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="flex-1">{item.label}</span>
            {active && <ChevronRight className="h-3.5 w-3.5" />}
          </Link>
        );
      })}
      </nav>

      <div className="mt-auto space-y-3 pt-8">
        <Link href="/" className="flex items-center justify-between rounded-lg border border-white/10 px-3 py-3 text-xs font-medium text-stone-300 transition-colors hover:border-orange-500/40 hover:text-white focus-visible:outline-2 focus-visible:outline-orange-400">
          Ana siteye dön <ArrowUpRight className="h-4 w-4" />
        </Link>
        <div className="rounded-xl bg-white/5 px-3 py-3">
          <div className="mb-2 truncate text-xs text-stone-400" title={email}>{email}</div>
        <button
          onClick={() => signOut({ callbackUrl: "/" })}
          className="flex w-full items-center rounded-md py-1.5 text-left text-xs font-medium text-stone-300 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-orange-400"
        >
          <LogOut className="mr-2.5 h-4 w-4" /> Çıkış yap
        </button>
        </div>
      </div>
    </div>
  );

  return (
    <EtsyDataProvider email={email || null}>
      <div className="min-h-screen bg-[#100e0c] text-stone-100">
        <div className="lg:hidden fixed top-0 inset-x-0 h-16 z-30 flex items-center gap-3 px-3 bg-[#17130f]/95 backdrop-blur-xl border-b border-white/10">
          <HamburgerButton onClick={toggleMobile} open={mobileOpen} className="text-[#a8a29e]" />
          <LogoMark size={30} className="shrink-0" />
          <div><p className="text-sm font-semibold text-white">Lean Automation</p><p className="text-[11px] text-orange-400">Etsy paneli</p></div>
        </div>

        <DrawerBackdrop open={mobileOpen} onClose={closeMobile} />

        <aside
          onClick={closeOnLinkClick(closeMobile)}
          className={cn(
            "w-64 bg-[#17130f] border-r border-white/10 flex-col fixed left-0 top-0 bottom-0 z-50 lg:z-40 overflow-y-auto flex",
            drawerPanelClass(mobileOpen)
          )}
        >
          {sidebarContent}
        </aside>

        <main className="relative min-h-screen px-4 pb-10 pt-20 sm:px-6 lg:ml-64 lg:p-8 xl:p-10">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </EtsyDataProvider>
  );
}
