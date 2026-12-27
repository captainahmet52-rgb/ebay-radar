"use client";

// Müşteri paneli kabuğu (eBay / Etsy / Amazon / Shopify için ortak): tasarım çubuğu, yan menü +
// platform değiştirici, üst başlık, mobil alt çubuk.
// Kapsam `.lean-dash` sınıfıdır (lean-theme.css); pazarlama ve admin bundan etkilenmez.

import "./lean-theme.css";
import "./panel-skins.css";
import "./panel-kabuk.css";
import Link from "next/link";
import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { ChevronLeft, ChevronRight, Ellipsis, ExternalLink, LogOut, Mail, Menu, Settings, type LucideIcon } from "lucide-react";
import { LEGAL } from "@/lib/site";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { LogoMark } from "@/components/logo";
import { leanFontClass } from "@/components/layout/lean-fonts";
import { useMobileDrawer, usePersistedCollapsed } from "@/components/layout/mobile-drawer";
import { SkinBar, useEnsureTheme } from "@/components/layout/theme";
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
  /** "Daha fazla" altında açılır grup. */
  collapsible?: boolean;
}

interface PlatformMeta {
  key: PlatformKey;
  label: string;
  href: string;
  /** Panel henüz hazırlanıyor: değiştiricide küçük etiketle işaretlenir. */
  preparing?: boolean;
}

const PLATFORMS: PlatformMeta[] = [
  { key: "ebay", label: "eBay", href: "/dashboard" },
  { key: "amazon", label: "Amazon", href: "/amazon", preparing: true },
  { key: "etsy", label: "Etsy", href: "/etsy" },
  { key: "shopify", label: "Shopify", href: "/shopify", preparing: true },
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

// Menü simge kutularının renkleri, sırayla
const KUTU = ["#7B3FE4", "#E8467C", "#E58A00", "#1C93E6", "#12996E", "#E0473E", "#5563E8", "#0E9AA7", "#B846D6", "#2E9E45", "#6E6592"];

// Vitrin tasarımında sayfa rengi yola göre değişir; ilk eşleşen kazanır
const VITRIN: [RegExp, string][] = [
  [/\/orders|\/stores|\/health/, "#8FE9CC"],
  [/\/listings|\/import|\/stock-log|\/extension/, "#8CCBFF"],
  [/\/messages|\/settings|\/help|\/egitim|\/cases/, "#C3A6FF"],
  [/\/products|\/depot|\/kategoriler|^\/etsy$/, "#FF9C86"],
  [/\/rakip|\/radar|\/referral|\/affiliate|\/fotograftan/, "#FFB3D1"],
];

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

function NavLink({ item, pathname, color }: { item: ShellNavItem; pathname: string; color: string }) {
  const Icon = item.icon;
  const active = isItemActive(item, pathname);
  const still = useReducedMotion();
  return (
    <li>
      <Link
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={item.role ? `ln-role-${item.role}` : undefined}
        title={item.label}
      >
        {active && (
          <motion.span
            className="ln-kayan"
            aria-hidden="true"
            layoutId={still ? undefined : "ln-kayan"}
            layoutDependency={pathname}
            transition={{ type: "spring", stiffness: 480, damping: 36 }}
          />
        )}
        <span className="ln-kr" aria-hidden="true" style={{ "--k": color } as React.CSSProperties}><Icon /></span>
        <span className="ln-ad">{item.label}</span>
        <NavBadge item={item} />
      </Link>
    </li>
  );
}

function MoreGroup({ group, pathname, colorOf }: { group: ShellNavGroup; pathname: string; colorOf: (href: string) => string }) {
  const hasActive = group.items.some((i) => isItemActive(i, pathname));
  const [open, setOpen] = useState(hasActive);
  useEffect(() => { if (hasActive) setOpen(true); }, [hasActive]);
  return (
    <div>
      <button type="button" className="ln-daha" aria-expanded={open} aria-controls="ln-daha" onClick={() => setOpen((v) => !v)} title="Daha fazla">
        <span className="ln-kr" aria-hidden="true" style={{ "--k": "#6E6592" } as React.CSSProperties}><Ellipsis /></span>
        <span className="ln-ad">Daha fazla</span>
        <ChevronRight className="ln-ok" aria-hidden="true" />
      </button>
      <div id="ln-daha" className={cn("ln-acilir", open && "ac")}>
        <ul>
          {group.items.map((item) => (
            <NavLink key={item.href} item={item} pathname={pathname} color={colorOf(item.href)} />
          ))}
        </ul>
      </div>
    </div>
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
  const [dar, toggleDar] = usePersistedCollapsed("lean-yan-dar");

  // Açık sayfa menünün görünmeyen altında kalmasın ("Daha fazla" açılma süresi beklenir)
  useEffect(() => {
    const t = window.setTimeout(() => {
      const nav = document.querySelector<HTMLElement>("#ln-sidebar .ln-nav");
      const item = nav?.querySelector('[aria-current="page"]');
      if (!nav || !item) return;
      const hidden = item.getBoundingClientRect().bottom - nav.getBoundingClientRect().bottom;
      if (hidden > 0) nav.scrollTop += hidden + 12;
    }, 350);
    return () => window.clearTimeout(t);
  }, [pathname]);

  const email = session?.user?.email ?? "";
  const plan = (session?.user?.plan ?? "starter") as "free" | "starter" | "basic" | "growth" | "pro" | "enterprise";

  const allItems = [...groups.flatMap((g) => g.items), ...roleItems];
  // En uzun eşleşen href sayfa başlığıdır (/dashboard/kaptan, /dashboard'dan önce gelsin)
  const current = allItems
    .filter((i) => isItemActive(i, pathname))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const pageTitle = current?.label ?? PLATFORM_TITLE[platform];
  const colorOf = (href: string) => KUTU[Math.max(0, allItems.findIndex((i) => i.href === href)) % KUTU.length];
  const home = PLATFORMS.find((p) => p.key === platform)?.href ?? "/dashboard";
  const vzPage = VITRIN.find(([re]) => re.test(pathname))?.[1] ?? "#FFC93C";

  return (
    <div className={cn("lean-dash", leanFontClass)} style={{ "--vz-page": vzPage } as React.CSSProperties}>
      <a className="ln-skip" href="#ln-main" inert={open}>İçeriğe geç</a>
      <SkinBar />
      <div className={cn("ln-app", dar && "dar")}>
        <motion.aside
          layoutRoot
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
          <Link className="ln-logo" href={home}>
            <LogoMark size={36} className="flex-shrink-0" />
            <span>Lean Automation</span>
          </Link>

          <nav className="ln-plat" aria-label="Platform seç">
            {PLATFORMS.map((p) => (
              <Link key={p.key} href={p.href} aria-current={p.key === platform ? "true" : undefined} title={p.label}>
                <span className="ln-plat-l">{p.label}</span>
                <span className="ln-plat-k" aria-hidden="true">{p.label.slice(0, 2)}</span>
                {p.preparing && <small>Hazırlanıyor</small>}
              </Link>
            ))}
          </nav>

          <motion.nav layoutScroll className="ln-nav" aria-label="Panel bölümleri">
            {groups.map((group, gi) =>
              group.collapsible ? (
                <MoreGroup key="daha" group={group} pathname={pathname} colorOf={colorOf} />
              ) : (
                <div key={group.label ?? gi}>
                  {group.label && <h2>{group.label}</h2>}
                  <ul>
                    {group.items.map((item) => (
                      <NavLink key={item.href} item={item} pathname={pathname} color={colorOf(item.href)} />
                    ))}
                  </ul>
                </div>
              )
            )}
            {roleItems.length > 0 && (
              <ul className="ln-roller">
                {roleItems.map((item) => (
                  <NavLink key={item.href} item={item} pathname={pathname} color={colorOf(item.href)} />
                ))}
              </ul>
            )}
          </motion.nav>

          <div className="ln-sb-foot">
            <div className="ln-user">
              <span className="ln-yuz" aria-hidden="true">{email[0]?.toUpperCase() ?? "U"}</span>
              <span className="ln-kim">
                <b title={email}>{email || "Kullanıcı"}</b>
                <Badge variant={plan} />
              </span>
              <button type="button" className="ln-daralt" onClick={toggleDar} aria-label={dar ? "Menüyü genişlet" : "Menüyü daralt"}>
                <ChevronLeft aria-hidden="true" />
              </button>
            </div>
            <div className="ln-alt">
              <Link href="/" title="Ana siteye dön">
                <ExternalLink aria-hidden="true" />
                <span>Ana site</span>
              </Link>
              {platform !== "ebay" && (
                <Link href="/dashboard/settings" title="Hesap ayarları">
                  <Settings aria-hidden="true" />
                  <span>Ayarlar</span>
                </Link>
              )}
              <a href={`mailto:${LEGAL.supportEmail}`} aria-label={`Destek: ${LEGAL.supportEmail}`} title={LEGAL.supportEmail}>
                <Mail aria-hidden="true" />
                <span>Destek</span>
              </a>
              <button type="button" title="Çıkış yap" onClick={() => signOut({ callbackUrl: signOutCallbackUrl })}>
                <LogOut aria-hidden="true" />
                <span>Çıkış yap</span>
              </button>
            </div>
          </div>
        </motion.aside>

        <div
          className={cn("ln-scrim", open && "on")}
          aria-hidden="true"
          onClick={dismiss}
        />

        <div className="ln-col" inert={open}>
          <header className="ln-top">
            <Link className="ln-logo" href={home} aria-label="Lean Automation, genel bakış">
              <LogoMark size={34} />
            </Link>
            <p className="ln-ttl">{pageTitle}</p>
            {topStart}
            <span className="ln-sp" />
            {topEnd}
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
