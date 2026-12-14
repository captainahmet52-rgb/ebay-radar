"use client";

import { useEffect } from "react";
import { useSession } from "next-auth/react";
import { useRouter, usePathname } from "next/navigation";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { TrialBanner } from "@/components/layout/trial-banner";
import { ReauthBanner } from "@/components/layout/reauth-banner";
import { DrawerBackdrop } from "@/components/layout/mobile-drawer";
import { SidebarShellProvider, useSidebarShell } from "@/components/layout/sidebar-context";
import { cn } from "@/lib/utils";

/** Sidebar + header + içerik; main marjı sidebar'ın daralma durumuna uyar (lg+). */
function DashboardShell({ children }: { children: React.ReactNode }) {
  const { collapsed, mobileOpen, closeMobile } = useSidebarShell();
  return (
    <div className="min-h-screen bg-slate-950">
      <Sidebar />
      <DrawerBackdrop open={mobileOpen} onClose={closeMobile} />
      <Header />
      <main
        className={cn(
          "ml-0 pt-16 min-h-screen transition-all duration-300",
          collapsed ? "lg:ml-[72px]" : "lg:ml-64"
        )}
      >
        <ReauthBanner />
        <TrialBanner />
        <div className="p-4 sm:p-6">{children}</div>
      </main>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace(`/login?callbackUrl=${encodeURIComponent(pathname)}`);
    }
  }, [status, router, pathname]);

  if (status === "loading") {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-600 to-blue-600 animate-pulse" />
          <p className="text-slate-400 text-sm">Yükleniyor...</p>
        </div>
      </div>
    );
  }

  if (!session) return null;

  return (
    <SidebarShellProvider>
      <DashboardShell>{children}</DashboardShell>
    </SidebarShellProvider>
  );
}
