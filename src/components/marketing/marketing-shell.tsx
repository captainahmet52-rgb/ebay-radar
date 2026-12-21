// Ana sayfanın açık tasarımını (.lp) alt sayfalara taşıyan ortak kabuk:
// fontlar + .lp kapsamı + üst gezinme + alt bilgi. Sunucu bileşenidir.

import type { ReactNode } from "react";
import type { Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import "@/components/landing/landing.css";
import "@/components/landing/landing-extra.css";
import "./marketing.css";
import { bricolage, figtree } from "@/components/landing/fonts";
import { LandingNav, type NavLinkItem } from "@/components/landing/landing-nav";
import { LandingFooter } from "@/components/landing/cta-footer";
import { PLATFORMS } from "@/components/landing/platforms";
import { getLanding } from "@/content/landing";

/** Alt sayfaların `export const viewport` değeri: tarayıcı çubuğu kâğıt rengine boyanır. */
export const MARKETING_VIEWPORT: Viewport = {
  themeColor: "#F6F4FB",
  width: "device-width",
  initialScale: 1,
};

const NAV_LINKS: readonly NavLinkItem[] = [
  ...PLATFORMS.map((p) => ({ href: getLanding(p.key).path, label: p.name })),
  { href: "/fiyatlar", label: "Fiyatlar" },
  { href: "/blog", label: "Blog" },
];

interface ShellProps {
  /** Geçerli bölümün yolu; gezinmede aria-current alır. */
  current?: string;
  /** "bare": gezinme ve alt bilgi yok, yalnız logo (giriş/kayıt). */
  chrome?: "full" | "bare";
  className?: string;
  children: ReactNode;
}

export function MarketingShell({ current, chrome = "full", className = "", children }: ShellProps) {
  const links = NAV_LINKS.map((l) => ({ ...l, current: l.href === current }));
  return (
    <div className={`lp mk ${className} ${bricolage.variable} ${figtree.variable}`.replace(/\s+/g, " ").trim()}>
      {chrome === "full" ? (
        <LandingNav links={links} />
      ) : (
        <header className="mk-bare">
          <div className="wrap">
            <Link className="logo" href="/" aria-label="Lean Automation ana sayfa">
              <Image src="/brand/ahtapot-mark-128.png" width={34} height={34} alt="" />
              Lean Automation
            </Link>
          </div>
        </header>
      )}
      <main id="icerik" className="mk-main">{children}</main>
      {chrome === "full" && <LandingFooter />}
    </div>
  );
}
