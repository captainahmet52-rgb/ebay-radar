"use client";

import { useEffect } from "react";
import { useSession } from "next-auth/react";
import { useRouter, usePathname } from "next/navigation";
import { EbayShell } from "@/components/layout/ebay-shell";
import { LoadingScreen } from "@/components/layout/loading-screen";

/** Oturum kapısı (eskiden layout.tsx): oturum yoksa girişe yönlendirir, varsa eBay kabuğunu çizer. */
export function DashboardGate({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace(`/login?callbackUrl=${encodeURIComponent(pathname)}`);
    }
  }, [status, router, pathname]);

  if (status === "loading") return <LoadingScreen />;
  if (!session) return null;

  return <EbayShell>{children}</EbayShell>;
}
