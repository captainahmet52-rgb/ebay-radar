"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutDashboard,
  Package,
  List,
  ShoppingCart,
  Settings,
  ChevronLeft,
  LogOut,
  Upload,
  CreditCard,
  ShieldCheck,
  Home,
  Store,
  Gift,
  Handshake,
  Chrome,
  HelpCircle,
  DownloadCloud,
  PlayCircle,
  Anchor,
  Shield,
  LifeBuoy,
  MessageSquare,
  Activity,
  Mail,
} from "lucide-react";
import { signOut, useSession } from "next-auth/react";
import { cn } from "@/lib/utils";
import { LEGAL } from "@/lib/site";
import { Badge } from "@/components/ui/badge";
import { LogoMark } from "@/components/logo";
import { useSidebarShell } from "@/components/layout/sidebar-context";
import { closeOnLinkClick, drawerPanelClass } from "@/components/layout/mobile-drawer";

// eBayBot paneli — sadece eBay'e ait sayfalar
const navItems = [
  { href: "/dashboard",             label: "Panel",         icon: LayoutDashboard },
  { href: "/dashboard/help",        label: "Nasıl Çalışır?", icon: HelpCircle },
  { href: "/dashboard/egitim",      label: "Eğitim Videoları", icon: PlayCircle },
  { href: "/dashboard/stores",      label: "Mağazalarım",   icon: Store },
  { href: "/dashboard/import",      label: "İlan İçe Aktar", icon: DownloadCloud },
  { href: "/dashboard/listings",    label: "eBay Listeler", icon: List },
  { href: "/dashboard/products",    label: "Ürünler",       icon: Package },
  { href: "/dashboard/orders",      label: "Siparişler",    icon: ShoppingCart },
  { href: "/dashboard/health",      label: "Hesap Kalkanı", icon: Shield },
  { href: "/dashboard/cases",       label: "Talepler (Cases)", icon: LifeBuoy },
  { href: "/dashboard/messages",    label: "Mesajlar",      icon: MessageSquare },
  { href: "/dashboard/stock-log",   label: "Stok & Fiyat",  icon: Activity },
  { href: "/dashboard/auto-upload", label: "Oto Yükleme",   icon: Upload },
  { href: "/dashboard/extension",   label: "Eklenti",       icon: Chrome },
  { href: "/dashboard/pricing",     label: "Paketler",      icon: CreditCard },
  { href: "/dashboard/referral",    label: "Davet Et",      icon: Gift },
  { href: "/dashboard/affiliate",   label: "Ortaklık",      icon: Handshake },
  { href: "/dashboard/settings",    label: "Ayarlar",       icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();
  const { data: session } = useSession();

  const { collapsed: collapsedPref, toggleCollapsed, mobileOpen, closeMobile, isDesktop } = useSidebarShell();
  // Mobil çekmecede her zaman tam (daraltılmamış) menü; daralma yalnızca lg+ için geçerli.
  const collapsed = collapsedPref && isDesktop;

  const plan = (session?.user?.plan ?? "starter") as "free" | "starter" | "basic" | "growth" | "pro" | "enterprise";
  const isAdmin = session?.user?.role === "admin";

  // Kaptan linki: rol sunucudan (DB + ADMIN_EMAIL) — oturumdaki rol girişte donar
  const [isKaptan, setIsKaptan] = useState(false);
  const userId = session?.user?.id;
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetch("/api/kaptan/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { kaptan?: string | null } | null) => { if (alive) setIsKaptan(Boolean(d?.kaptan)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [userId]);

  // Partner Paneli linki: yetki sunucudan (DB isAffiliate / admin)
  const [isPartner, setIsPartner] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetch("/api/partner/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { partner?: boolean } | null) => { if (alive) setIsPartner(Boolean(d?.partner)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [userId]);

  return (
    <motion.aside
      animate={{ width: collapsed ? 72 : 256 }}
      transition={{ duration: 0.3, ease: [0.4, 0, 0.2, 1] }}
      initial={false}
      onClick={closeOnLinkClick(closeMobile)}
      className={cn(
        "fixed left-0 top-0 h-dvh bg-slate-900/80 backdrop-blur-xl border-r border-slate-700/50 z-50 lg:z-40 flex flex-col overflow-hidden",
        drawerPanelClass(mobileOpen)
      )}
    >
      {/* Logo + platform */}
      <div className="flex items-center gap-3 px-4 py-5 border-b border-slate-700/50 min-h-[72px]">
        <LogoMark size={36} className="flex-shrink-0" />
        <AnimatePresence>
          {!collapsed && (
            <motion.div
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden leading-none"
            >
              <p className="font-black text-white text-sm flex items-center gap-1.5">
                Lean Automation
                <span className="w-1.5 h-1.5 rounded-full bg-blue-400" />
              </p>
              <p className="text-[10px] text-slate-400 mt-1">eBay Paneli</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Ana Sayfa / Platform değiştir */}
      <div className="px-3 pt-3">
        <Link href="/">
          <motion.div
            whileHover={{ x: 2 }}
            whileTap={{ scale: 0.97 }}
            className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/5 transition-all duration-200 cursor-pointer border border-slate-700/40"
          >
            <Home className="h-5 w-5 flex-shrink-0" />
            <AnimatePresence>
              {!collapsed && (
                <motion.span
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.2 }}
                  className="text-sm font-medium truncate"
                >
                  Ana Sayfa
                </motion.span>
              )}
            </AnimatePresence>
          </motion.div>
        </Link>
      </div>

      {/* Nav */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {navItems.map(({ href, label, icon: Icon }) => {
          const isActive =
            href === "/dashboard"
              ? pathname === "/dashboard"
              : pathname.startsWith(href);

          return (
            <Link key={href} href={href}>
              <motion.div
                whileHover={{ x: 2 }}
                whileTap={{ scale: 0.97 }}
                className={cn(
                  "flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200 group cursor-pointer",
                  isActive
                    ? "bg-gradient-to-r from-violet-600/20 to-blue-600/10 border border-violet-500/20 text-white shadow-lg shadow-violet-500/10"
                    : "text-slate-400 hover:text-white hover:bg-white/5"
                )}
              >
                <Icon
                  className={cn(
                    "h-5 w-5 flex-shrink-0",
                    isActive ? "text-violet-400" : "group-hover:text-slate-200"
                  )}
                />
                <AnimatePresence>
                  {!collapsed && (
                    <motion.span
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      transition={{ duration: 0.2 }}
                      className="text-sm font-medium truncate"
                    >
                      {label}
                    </motion.span>
                  )}
                </AnimatePresence>
                {isActive && (
                  <motion.div
                    layoutId="active-indicator"
                    className="ml-auto w-1 h-4 rounded-full bg-gradient-to-b from-violet-500 to-blue-500"
                  />
                )}
              </motion.div>
            </Link>
          );
        })}
      </nav>

      {/* Tedarikçi paneli (Etsy siparişlerini üreten tedarikçiler) */}
      {session?.user?.role === "supplier" && (
        <div className="px-3 pb-1">
          <Link
            href="/dashboard/tedarikci"
            className={cn(
              "flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200",
              pathname.startsWith("/dashboard/tedarikci")
                ? "bg-orange-500/15 border border-orange-500/30 text-white"
                : "text-orange-400 hover:text-orange-300 hover:bg-orange-500/10"
            )}
          >
            <Package className="h-5 w-5 flex-shrink-0" />
            {!collapsed && <span className="text-sm font-medium truncate">Tedarikçi Paneli</span>}
          </Link>
        </div>
      )}

      {/* Kaptan Paneli (auto order operatörü + admin) */}
      {(session?.user?.role === "operator" || isAdmin || isKaptan) && (
        <div className="px-3 pb-1">
          <Link
            href="/dashboard/kaptan"
            className={cn(
              "flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200",
              pathname.startsWith("/dashboard/kaptan")
                ? "bg-gradient-to-r from-cyan-600/20 to-violet-600/10 border border-cyan-500/30 text-white shadow-lg shadow-cyan-500/10"
                : "text-cyan-400 hover:text-cyan-300 hover:bg-cyan-500/10"
            )}
          >
            <Anchor className="h-5 w-5 flex-shrink-0" />
            {!collapsed && <span className="text-sm font-medium truncate">Kaptan Paneli</span>}
          </Link>
        </div>
      )}

      {/* Partner Paneli (onaylı affiliate + admin) */}
      {isPartner && (
        <div className="px-3 pb-1">
          <Link
            href="/dashboard/partner"
            className={cn(
              "flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200",
              pathname.startsWith("/dashboard/partner")
                ? "bg-gradient-to-r from-fuchsia-600/20 to-violet-600/10 border border-fuchsia-500/30 text-white shadow-lg shadow-fuchsia-500/10"
                : "text-fuchsia-400 hover:text-fuchsia-300 hover:bg-fuchsia-500/10"
            )}
          >
            <Handshake className="h-5 w-5 flex-shrink-0" />
            {!collapsed && <span className="text-sm font-medium truncate">Partner Paneli</span>}
          </Link>
        </div>
      )}

      {/* Admin Link */}
      {isAdmin && (
        <div className="px-3 pb-1">
          <Link href="/admin">
            <motion.div
              whileHover={{ x: 2 }}
              whileTap={{ scale: 0.97 }}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200 group cursor-pointer",
                pathname.startsWith("/admin")
                  ? "bg-gradient-to-r from-red-600/20 to-orange-600/10 border border-red-500/20 text-white shadow-lg shadow-red-500/10"
                  : "text-red-400 hover:text-red-300 hover:bg-red-500/10"
              )}
            >
              <ShieldCheck
                className={cn(
                  "h-5 w-5 flex-shrink-0",
                  pathname.startsWith("/admin") ? "text-red-400" : "text-red-500"
                )}
              />
              <AnimatePresence>
                {!collapsed && (
                  <motion.span
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -8 }}
                    transition={{ duration: 0.2 }}
                    className="text-sm font-medium truncate"
                  >
                    Admin Panel
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.div>
          </Link>
        </div>
      )}

      {/* Footer */}
      <div className="p-3 border-t border-slate-700/50 space-y-2">
        {/* User info */}
        <div className={cn("flex items-center gap-3 px-3 py-2", collapsed && "justify-center")}>
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-violet-500 to-blue-500 flex items-center justify-center flex-shrink-0 text-xs font-bold text-white">
            {session?.user?.email?.[0]?.toUpperCase() ?? "U"}
          </div>
          <AnimatePresence>
            {!collapsed && (
              <motion.div
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.2 }}
                className="flex-1 min-w-0"
              >
                <p className="text-xs text-white truncate">{session?.user?.email ?? "Kullanıcı"}</p>
                <Badge variant={plan} className="mt-0.5 text-[10px]" />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Destek e-postası (daraltılmış menüde yalnız ikon) */}
        <a
          href={`mailto:${LEGAL.supportEmail}`}
          title={`Destek: ${LEGAL.supportEmail}`}
          aria-label={`Destek: ${LEGAL.supportEmail}`}
          className={cn(
            "flex items-center gap-2 px-3 text-[11px] text-slate-500 hover:text-slate-300 transition-colors",
            collapsed && "justify-center"
          )}
        >
          <Mail className="h-3.5 w-3.5 flex-shrink-0" />
          {!collapsed && <span className="truncate">Destek: {LEGAL.supportEmail}</span>}
        </a>

        {/* Logout */}
        <button
          onClick={() => signOut({ callbackUrl: "/login" })}
          className={cn(
            "flex items-center gap-3 w-full px-3 py-2 rounded-xl text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-all duration-200",
            collapsed && "justify-center"
          )}
        >
          <LogOut className="h-4 w-4 flex-shrink-0" />
          <AnimatePresence>
            {!collapsed && (
              <motion.span
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.2 }}
                className="text-sm font-medium"
              >
                Çıkış Yap
              </motion.span>
            )}
          </AnimatePresence>
        </button>

        {/* Collapse toggle */}
        <button
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Menüyü genişlet" : "Menüyü daralt"}
          className="hidden lg:flex items-center justify-center w-full py-2 rounded-xl text-slate-500 hover:text-white hover:bg-white/5 transition-all duration-200"
        >
          <motion.div
            animate={{ rotate: collapsed ? 180 : 0 }}
            transition={{ duration: 0.3 }}
          >
            <ChevronLeft className="h-4 w-4" />
          </motion.div>
        </button>
      </div>
    </motion.aside>
  );
}
