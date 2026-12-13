"use client";

// eBay panel kabuğu: kenar çubuğu daralma durumu + mobil çekmece durumu tek yerde.
// Sidebar, Header ve <main> aynı durumu okur (main marjı daralmaya uyar).

import { createContext, useContext, useMemo } from "react";
import { useMobileDrawer, usePersistedCollapsed } from "@/components/layout/mobile-drawer";

const COLLAPSED_KEY = "sidebar-collapsed";

interface SidebarShellState {
  /** Masaüstü (lg+) daraltma tercihi. */
  collapsed: boolean;
  toggleCollapsed: () => void;
  /** Mobil çekmece açık mı. */
  mobileOpen: boolean;
  closeMobile: () => void;
  toggleMobile: () => void;
  isDesktop: boolean;
}

const SidebarShellContext = createContext<SidebarShellState | null>(null);

export function SidebarShellProvider({ children }: { children: React.ReactNode }) {
  const [collapsed, toggleCollapsed] = usePersistedCollapsed(COLLAPSED_KEY);
  const { open, close, toggle, isDesktop } = useMobileDrawer();

  const value = useMemo<SidebarShellState>(
    () => ({
      collapsed,
      toggleCollapsed,
      mobileOpen: open,
      closeMobile: close,
      toggleMobile: toggle,
      isDesktop,
    }),
    [collapsed, toggleCollapsed, open, close, toggle, isDesktop]
  );

  return <SidebarShellContext.Provider value={value}>{children}</SidebarShellContext.Provider>;
}

export function useSidebarShell(): SidebarShellState {
  const ctx = useContext(SidebarShellContext);
  if (!ctx) throw new Error("useSidebarShell, SidebarShellProvider içinde kullanılmalı");
  return ctx;
}
