"use client";

// Müşteri paneli kabuğu (eBay / Etsy / Amazon / Shopify için ortak): koyu kenar çubuğu +
// platform değiştirici, üst çubuk, mobil alt çubuk, tema. Onaylı tasarım: panel.html.
// Kapsam `.lean-dash` sınıfıdır (lean-theme.css); pazarlama ve admin bundan etkilenmez.

import "./lean-theme.css";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { ExternalLink, LogOut, Mail, Menu, Settings, type LucideIcon } from "lucide-react";
import { LEGAL } from "@/lib/site";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { LogoMark } from "@/components/logo";
import { leanFontClass } from "@/components/layout/lean-fonts";
import { useMobileDrawer } from "@/components/layout/mobile-drawer";
import { ThemeToggle, useEnsureTheme } from "@/components/layout/theme";
import { TelegramWelcomeDialog } from "@/components/telegram-welcome-dialog";

export type PlatformKey = "ebay" | "amazon" | "etsy" | "shopify";

export interface ShellNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  /** Rozet sayısı (gerçek veriden); 0 / null ise gösterilmez. */
  badge?: number | null;
  /** Rozetin ekran okuyucu metni. */
  badgeLabel?: string;
  /** Rol bağlantıları (Kaptan, Partner...) kendi vurgu rengini alır. */
  role?: "kaptan" | "partner" | "supplier" | "admin";
}

export interface ShellNavGroup {
  label?: string;
  items: ShellNavItem[];
}

interface PlatformMeta {
  key: PlatformKey;
  label: string;
  href: string;
  color: string;
  /** Panel henüz hazırlanıyor: değiştiricide küçük etiketle işaretlenir. */
  preparing?: boolean;
}

const PLATFORMS: PlatformMeta[] = [
  { key: "ebay", label: "eBay", href: "/dashboard", color: "var(--sky)" },
  { key: "amazon", label: "Amazon", href: "/amazon", color: "var(--cap)", preparing: true },
  { key: "etsy", label: "Etsy", href: "/etsy", color: "var(--rose)" },
  { key: "shopify", label: "Shopify", href: "/shopify", color: "var(--tag)", preparing: true },
];

const PLATFORM_TITLE: Record<PlatformKey, string> = {
  ebay: "eBay paneli",
  amazon: "Amazon paneli",
  etsy: "Etsy paneli",
  shopify: "Shopify paneli",
};

interface PlatformShellProps {
  platform: PlatformKey;
  groups: ShellNavGroup[];
  /** Rol bağlantıları (Kaptan / Partner / Tedarikçi / Admin); ana listenin altında. */
  roleItems?: ShellNavItem[];
  /** Mobil alt çubuktaki 4 sekme; Menü düğmesi kendiliğinden eklenir. */
  tabs: ShellNavItem[];
  /** Üst çubukta başlığın yanı (ör. mağaza çipi). */
  topStart?: React.ReactNode;
  /** Üst çubukta tema düğmesinin solu (ör. Telegram durumu). */
  topEnd?: React.ReactNode;
  /** İçeriğin en üstünde, sayfalardan önce (ör. Hazırlanıyor bandı, uyarı çubukları). */
  banner?: React.ReactNode;
  /**
   * Henüz yeni tasarıma geçmemiş sayfalar (Amazon, Shopify): aydınlık temada satır içi koyu zemin
   * stilleri çevrilir, karanlık temada içerik iç boşluklu çerçevede durur (lean-theme.css).
   */
  legacy?: boolean;
  signOutCallbackUrl?: string;
  children: React.ReactNode;
}

function isItemActive(item: ShellNavItem, pathname: string): boolean {
  return item.exact ? pathname === item.href : pathname.startsWith(item.href);
}

function NavBadge({ item }: { item: ShellNavItem }) {
  if (!item.badge) return null;
  return (
    <span className="ln-n" aria-label={item.badgeLabel ?? `${item.badge} bekliyor`}>
      {item.badge > 99 ? "99+" : item.badge}
    </span>
  );
}

function NavLink({ item, pathname }: { item: ShellNavItem; pathname: string }) {
  const Icon = item.icon;
  const active = isItemActive(item, pathname);
  return (
    <li>
      <Link
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={item.role ? `ln-role-${item.role}` : undefined}
      >
        <Icon aria-hidden="true" />
        <span>{item.label}</span>
        <NavBadge item={item} />
      </Link>
    </li>
  );
}

export function PlatformShell({
  platform,
  groups,
  roleItems = [],
  tabs,
  topStart,
  topEnd,
  banner,
  legacy = false,
  signOutCallbackUrl = "/login",
  children,
}: PlatformShellProps) {
  useEnsureTheme();
  const pathname = usePathname();
  const { data: session } = useSession();
  const { open, close, dismiss, toggle, panelRef } = useMobileDrawer();

  const email = session?.user?.email ?? "";
  const plan = (session?.user?.plan ?? "starter") as "free" | "starter" | "basic" | "growth" | "pro" | "enterprise";

  const allItems = [...groups.flatMap((g) => g.items), ...roleItems];
  // En uzun eşleşen href sayfa başlığıdır (/dashboard/kaptan, /dashboard'dan önce gelsin)
  const current = allItems
    .filter((i) => isItemActive(i, pathname))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const pageTitle = current?.label ?? PLATFORM_TITLE[platform];

  return (
    <div className={cn("lean-dash", leanFontClass)}>
      <a className="ln-skip" href="#ln-main" inert={open}>İçeriğe geç</a>
      <div className="ln-app">
        <aside
          id="ln-sidebar"
          ref={panelRef}
          tabIndex={-1}
          className={cn("ln-sb", open && "open")}
          aria-label="Ana menü"
          onClick={(e) => {
            const link = (e.target as HTMLElement).closest("a");
            // Aynı sayfanın bağlantısı: rota değişmez, odak açan düğmeye döner
            if (link) (link.getAttribute("href") === pathname ? dismiss : close)();
          }}
        >
          <Link className="ln-logo" href={PLATFORMS.find((p) => p.key === platform)?.href ?? "/dashboard"}>
            <LogoMark size={34} className="flex-shrink-0" />
            <span>
              Lean Automation
              <small>{PLATFORM_TITLE[platform]}</small>
            </span>
          </Link>

          <nav className="ln-plat" aria-label="Platform seç">
            {PLATFORMS.map((p) => (
              <Link
                key={p.key}
                href={p.href}
                aria-current={p.key === platform ? "true" : undefined}
                style={{ "--c": p.color } as React.CSSProperties}
              >
                <i aria-hidden="true" />
                {p.label}
                {p.preparing && <small>Hazırlanıyor</small>}
              </Link>
            ))}
          </nav>

          <nav className="ln-nav" aria-label="Panel bölümleri">
            {groups.map((group, gi) => (
              <div key={group.label ?? gi}>
                {group.label && <h2>{group.label}</h2>}
                <ul>
                  {group.items.map((item) => (
                    <NavLink key={item.href} item={item} pathname={pathname} />
                  ))}
                </ul>
              </div>
            ))}
            {roleItems.length > 0 && (
              <ul className="mt-3">
                {roleItems.map((item) => (
                  <NavLink key={item.href} item={item} pathname={pathname} />
                ))}
              </ul>
            )}
          </nav>

          <div className="ln-sb-foot">
            <Link className="ln-sb-link" href="/">
              <ExternalLink aria-hidden="true" />
              <span>Ana siteye dön</span>
            </Link>
            {platform !== "ebay" && (
              <Link className="ln-sb-link" href="/dashboard/settings">
                <Settings aria-hidden="true" />
                <span>Hesap ayarları</span>
              </Link>
            )}
            <a
              className="ln-sb-link"
              href={`mailto:${LEGAL.supportEmail}`}
              aria-label={`Destek: ${LEGAL.supportEmail}`}
            >
              <Mail aria-hidden="true" />
              <span>Destek: {LEGAL.supportEmail}</span>
            </a>
            <div className="ln-user">
              <span className="ln-avatar" aria-hidden="true">{email[0]?.toUpperCase() ?? "U"}</span>
              <span>
                <b title={email}>{email || "Kullanıcı"}</b>
                <Badge variant={plan} className="mt-0.5 text-[10px]" />
              </span>
            </div>
            <button type="button" className="ln-sb-link" onClick={() => signOut({ callbackUrl: signOutCallbackUrl })}>
              <LogOut aria-hidden="true" />
              <span>Çıkış yap</span>
            </button>
          </div>
        </aside>

        <div
          className={cn("ln-scrim", open && "on")}
          aria-hidden="true"
          onClick={dismiss}
        />

        <div className="ln-col" inert={open}>
          <header className="ln-top">
            <Link className="ln-logo" href={PLATFORMS.find((p) => p.key === platform)?.href ?? "/dashboard"} aria-label="Lean Automation, genel bakış">
              <LogoMark size={34} />
            </Link>
            <p className="ln-ttl">{pageTitle}</p>
            {topStart}
            <span className="ln-sp" />
            {topEnd}
            <ThemeToggle />
          </header>

          <main id="ln-main" className="ln-main" tabIndex={-1}>
            <div className="mx-auto w-full max-w-[1240px] ln-fade">
              {banner}
              {legacy ? <div className="ln-legacy">{children}</div> : children}
            </div>
          </main>
        </div>
      </div>

      <TelegramWelcomeDialog />

      <nav className="ln-tabbar" aria-label="Hızlı gezinme" inert={open}>
        {tabs.slice(0, 4).map((item) => {
          const Icon = item.icon;
          const active = isItemActive(item, pathname);
          return (
            <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
              <Icon aria-hidden="true" />
              <span>{item.label}</span>
              <NavBadge item={item} />
            </Link>
          );
        })}
        <button type="button" onClick={toggle} aria-expanded={open} aria-controls="ln-sidebar">
          <Menu aria-hidden="true" />
          <span className="t">Menü</span>
        </button>
      </nav>
    </div>
  );
}
