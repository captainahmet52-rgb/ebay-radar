"use client";

// eBay paneli (src/app/dashboard) kabuğu: gerçek gezinme öğeleri, rol bağlantıları,
// mağaza çipi ve Telegram durumu mevcut API'lerden gelir. Görünüm platform-shell.tsx'te.

import { useEffect, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { useSession } from "next-auth/react";
import {
  Activity, Anchor, CreditCard, Crosshair, DownloadCloud, Gift, Handshake, HelpCircle, LayoutDashboard,
  LifeBuoy, List, MessageSquare, Package, PlayCircle, Chrome, Send, Settings, Shield, ShieldCheck,
  ShoppingCart, Store, Warehouse,
} from "lucide-react";
import { PlatformShell, type ShellNavGroup, type ShellNavItem } from "@/components/layout/platform-shell";
import { TrialBanner } from "@/components/layout/trial-banner";
import { ReauthBanner } from "@/components/layout/reauth-banner";
import { SharedStoreBar } from "@/components/layout/shared-store-bar";
import { storeName } from "@/lib/store-name";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

const MARKET_LABEL: Record<string, string> = {
  EBAY_US: "ABD", EBAY_GB: "İngiltere", EBAY_DE: "Almanya", EBAY_AU: "Avustralya",
};

interface EbayAccountLite { ebayUserId: string; ebayUsername?: string | null; marketplace: string; isActive: boolean; needsReauth: boolean }

function EbayStoreChip() {
  const { data, isLoading } = useSWR<{ data?: EbayAccountLite[] }>("/api/ebay/accounts", fetcher, { revalidateOnFocus: false });
  if (isLoading || !data?.data) return null;
  const account = data.data.find((a) => a.isActive) ?? data.data[0];
  if (!account) {
    return (
      <Link className="ln-store" href="/dashboard/stores">
        <span><b>Mağaza bağlı değil</b><small>eBay mağazanı bağla</small></span>
      </Link>
    );
  }
  const market = MARKET_LABEL[account.marketplace] ?? account.marketplace.replace("EBAY_", "");
  return (
    <Link className="ln-store" href="/dashboard/stores" aria-label={`Bağlı mağaza: ${storeName(account)}, ${market}`}>
      <span><b>{storeName(account)}</b><small>{account.marketplace}, konum {market}</small></span>
      {account.needsReauth ? (
        <span className="ln-live warn"><i aria-hidden="true" />Yeniden bağla</span>
      ) : (
        <span className="ln-live"><i aria-hidden="true" />eBay bağlı</span>
      )}
    </Link>
  );
}

function TelegramChip() {
  const { data } = useSWR<{ data?: { telegramChatId?: string } }>("/api/settings/notifications", fetcher, { revalidateOnFocus: false });
  if (!data?.data?.telegramChatId) return null;
  return (
    <span className="ln-tg" role="status">
      <Send aria-hidden="true" />Telegram bağlı<i aria-hidden="true" />
    </span>
  );
}

export function EbayShell({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  const { data: stats } = useSWR<{ pendingOrders?: number }>("/api/orders/stats", fetcher, { revalidateOnFocus: false });
  const isAdmin = session?.user?.role === "admin";
  const userId = session?.user?.id;

  // Kaptan / Partner linkleri: yetki sunucudan (DB + ADMIN_EMAIL); oturumdaki rol girişte donar
  const [isKaptan, setIsKaptan] = useState(false);
  const [isPartner, setIsPartner] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetch("/api/kaptan/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { kaptan?: string | null } | null) => { if (alive) setIsKaptan(Boolean(d?.kaptan)); })
      .catch(() => {});
    fetch("/api/partner/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { partner?: boolean } | null) => { if (alive) setIsPartner(Boolean(d?.partner)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [userId]);

  const pending = stats?.pendingOrders ?? 0;
  const orders: ShellNavItem = {
    href: "/dashboard/orders", label: "Siparişler", icon: ShoppingCart,
    badge: pending, badgeLabel: `${pending} sipariş bekliyor`,
  };

  const groups: ShellNavGroup[] = [
    {
      items: [
        { href: "/dashboard", label: "Panel", icon: LayoutDashboard, exact: true },
        { href: "/dashboard/listings", label: "İlanlar", icon: List },
        orders,
        { href: "/dashboard/messages", label: "Mesajlar", icon: MessageSquare },
      ],
    },
    {
      label: "Ürün",
      items: [
        { href: "/dashboard/products", label: "Ürünler", icon: Package },
        { href: "/dashboard/depot", label: "Ürün deposu", icon: Warehouse },
        { href: "/dashboard/rakip", label: "Rakip mağazalar", icon: Crosshair },
        { href: "/dashboard/import", label: "İlan içe aktar", icon: DownloadCloud },
        { href: "/dashboard/stock-log", label: "Stok ve fiyat", icon: Activity },
      ],
    },
    {
      label: "Mağaza",
      items: [
        { href: "/dashboard/stores", label: "Mağazalarım", icon: Store },
        { href: "/dashboard/health", label: "Hesap kalkanı", icon: Shield },
      ],
    },
    {
      collapsible: true,
      items: [
        { href: "/dashboard/cases", label: "Talepler", icon: LifeBuoy },
        { href: "/dashboard/extension", label: "Eklenti", icon: Chrome },
        { href: "/dashboard/pricing", label: "Paketler", icon: CreditCard },
        { href: "/dashboard/referral", label: "Davet et", icon: Gift },
        { href: "/dashboard/affiliate", label: "Ortaklık", icon: Handshake },
        { href: "/dashboard/egitim", label: "Eğitim videoları", icon: PlayCircle },
        { href: "/dashboard/help", label: "Nasıl çalışır?", icon: HelpCircle },
        { href: "/dashboard/settings", label: "Ayarlar", icon: Settings },
      ],
    },
  ];

  const roleItems: ShellNavItem[] = [];
  if (session?.user?.role === "supplier") roleItems.push({ href: "/dashboard/tedarikci", label: "Tedarikçi Paneli", icon: Package, role: "supplier" });
  if (session?.user?.role === "operator" || isAdmin || isKaptan) roleItems.push({ href: "/dashboard/kaptan", label: "Kaptan Paneli", icon: Anchor, role: "kaptan" });
  if (isPartner) roleItems.push({ href: "/dashboard/partner", label: "Partner Paneli", icon: Handshake, role: "partner" });
  if (isAdmin) roleItems.push({ href: "/admin", label: "Admin Panel", icon: ShieldCheck, role: "admin" });

  const tabs: ShellNavItem[] = [
    { href: "/dashboard", label: "Panel", icon: LayoutDashboard, exact: true },
    { href: "/dashboard/listings", label: "İlanlar", icon: List },
    { ...orders, label: "Siparişler" },
    { href: "/dashboard/messages", label: "Mesajlar", icon: MessageSquare },
  ];

  return (
    <PlatformShell
      platform="ebay"
      groups={groups}
      roleItems={roleItems}
      tabs={tabs}
      topStart={<EbayStoreChip />}
      topEnd={<TelegramChip />}
      banner={
        <>
          <SharedStoreBar />
          <ReauthBanner />
          <TrialBanner />
        </>
      }
    >
      {children}
    </PlatformShell>
  );
}
