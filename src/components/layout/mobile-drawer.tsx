"use client";

// Panel kabuklarının (eBay / Shopify / Amazon / Etsy) ortak mobil çekmece parçaları.
// lg (1024px) altında kenar çubuğu ekran dışındadır; hamburger ile üstüne kayarak açılır.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { cn } from "@/lib/utils";

const DESKTOP_QUERY = "(min-width: 1024px)";

function subscribeDesktop(onChange: () => void) {
  const mql = window.matchMedia(DESKTOP_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

/** lg+ mı? Sunucuda/ilk hidrasyonda false; sonra gerçek değere geçer (uyuşmazlık olmaz). */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false
  );
}

/** Kenar çubuğu daralma tercihi; localStorage'dan hidrasyondan sonra okunur (render'da window yok). */
export function usePersistedCollapsed(storageKey: string): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(storageKey) === "true");
    } catch {
      // localStorage erişilemezse varsayılan (açık) kalır
    }
  }, [storageKey]);

  const toggle = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(storageKey, String(next));
      } catch {
        // yok say
      }
      return next;
    });
  }, [storageKey]);

  return [collapsed, toggle];
}

/**
 * Çekmece durumu: Escape, rota değişimi ve masaüstüne geçişte kapanır; açıkken gövde kaydırması kilitlenir.
 * Açılınca odak `panelRef`e geçer; `dismiss` (Escape, arka plan) odağı açan düğmeye geri verir,
 * `close` (başka sayfaya gidiş) vermez. Arkadaki içeriği `inert` yapmak çağıranın işidir.
 */
export function useMobileDrawer() {
  const pathname = usePathname();
  const isDesktop = useIsDesktop();
  const [open, setOpen] = useState(false);

  const panelRef = useRef<HTMLElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const restoreRef = useRef(false);

  const close = useCallback(() => setOpen(false), []);
  const dismiss = useCallback(() => {
    restoreRef.current = true;
    setOpen(false);
  }, []);
  // Safari tıklanan düğmeye odak vermez; açanı document.activeElement yerine olaydan al.
  const toggle = useCallback((e: React.MouseEvent<HTMLElement>) => {
    openerRef.current = e.currentTarget;
    setOpen((v) => !v);
  }, []);

  // Efekt commit sonrası çalışır: panel görünür (açılışta visibility gecikmesi yok), inert kalkmış olur.
  useEffect(() => {
    if (open) panelRef.current?.focus();
    else if (restoreRef.current) openerRef.current?.focus();
    restoreRef.current = false;
  }, [open]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (isDesktop) setOpen(false);
  }, [isDesktop]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, dismiss]);

  return { open, close, dismiss, toggle, isDesktop, panelRef };
}

/** Kenar çubuğunun mobilde kayma + görünürlük sınıfları; lg+ her zaman görünür. */
export function drawerPanelClass(open: boolean): string {
  return cn(
    "max-w-[85vw] transition-[transform,visibility] duration-300 ease-out lg:max-w-none lg:translate-x-0 lg:visible",
    open ? "translate-x-0 visible" : "-translate-x-full invisible"
  );
}

/** Çekmece açıkken koyu arka plan; dokununca kapatır. */
export function DrawerBackdrop({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <div
      aria-hidden="true"
      onClick={onClose}
      className={cn(
        "lg:hidden fixed inset-0 z-40 bg-black/60 transition-opacity duration-300",
        open ? "opacity-100" : "pointer-events-none opacity-0"
      )}
    />
  );
}

/** >=44px dokunma alanlı hamburger düğmesi (yalnızca lg altında görünür). */
export function HamburgerButton({
  onClick,
  open,
  className,
}: {
  onClick: () => void;
  open: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Menüyü aç"
      aria-expanded={open}
      className={cn(
        "lg:hidden inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition-colors",
        className
      )}
    >
      <Menu className="h-6 w-6" />
    </button>
  );
}

/** Aside içindeki bir bağlantıya dokunulunca (aynı sayfaya bile olsa) çekmeceyi kapatır. */
export function closeOnLinkClick(close: () => void) {
  return (e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("a")) close();
  };
}
