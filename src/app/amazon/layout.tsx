"use client";

import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { Loader2 } from "lucide-react";
import { AmazonSidebar } from "@/components/amazon/sidebar";
import { AMZ_ACCENT } from "@/components/amazon/shared";
import { LogoMark } from "@/components/logo";
import {
  DrawerBackdrop, HamburgerButton, useMobileDrawer, usePersistedCollapsed,
} from "@/components/layout/mobile-drawer";
import { cn } from "@/lib/utils";

export default function AmazonLayout({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const { open, close, toggle, isDesktop } = useMobileDrawer();
  const [collapsed, toggleCollapsed] = usePersistedCollapsed("amz-sidebar-collapsed");

  useEffect(() => {
    if (status === "unauthenticated") router.replace(`/login?callbackUrl=${encodeURIComponent(pathname)}`);
  }, [status, router, pathname]);

  if (status !== "authenticated") {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#050608" }}>
        <Loader2 className="h-8 w-8 animate-spin" style={{ color: AMZ_ACCENT }} />
      </div>
    );
  }

  return (
    <div className="min-h-screen text-white" style={{ background: "#050608" }}>
      {/* Mobil üst çubuk (lg altı) */}
      <div
        className="lg:hidden fixed top-0 inset-x-0 h-14 z-30 flex items-center gap-2 px-2"
        style={{ background: "rgba(6,14,10,0.9)", backdropFilter: "blur(20px)", borderBottom: "1px solid rgba(255,255,255,0.06)" }}
      >
        <HamburgerButton onClick={toggle} open={open} />
        <LogoMark size={28} />
        <p className="font-black text-sm flex items-center gap-1.5">
          AmazonBot <span className="w-1.5 h-1.5 rounded-full" style={{ background: AMZ_ACCENT }} />
        </p>
      </div>

      <DrawerBackdrop open={open} onClose={close} />
      <AmazonSidebar
        collapsedPref={collapsed}
        onToggleCollapsed={toggleCollapsed}
        isDesktop={isDesktop}
        mobileOpen={open}
        onCloseMobile={close}
      />
      <main className={cn("pt-14 lg:pt-0 min-h-screen transition-[margin] duration-300", collapsed ? "lg:ml-[72px]" : "lg:ml-[240px]")}>
        <div className={cn("fixed inset-0 pointer-events-none overflow-hidden", collapsed ? "lg:ml-[72px]" : "lg:ml-[240px]")}>
          <div className="absolute -top-32 right-0 w-[55vw] h-[60vh]"
            style={{ background: `radial-gradient(ellipse at top right, ${AMZ_ACCENT}1c 0%, transparent 65%)` }} />
        </div>
        <div className="relative z-10 px-4 py-6 md:px-10 md:py-8">{children}</div>
      </main>
    </div>
  );
}
