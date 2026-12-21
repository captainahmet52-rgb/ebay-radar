"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { signOut, useSession } from "next-auth/react";

export interface NavLinkItem {
  href: string;
  label: string;
  current?: boolean;
}

/** Üst gezinme: kaydırınca bulanık zemin; oturum açıksa panele/çıkışa döner.
 *  `links` verilmezse ana sayfanın bölüm bağlantıları görünür; alt sayfalar kendi listesini geçer. */
export function LandingNav({ links }: { links?: readonly NavLinkItem[] }) {
  const { status } = useSession();
  const authed = status === "authenticated";
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <header className={`nav${scrolled ? " scrolled" : ""}`}>
      <div className="wrap nav-in">
        <Link className="logo" href="/" aria-label="Lean Automation ana sayfa">
          <Image src="/brand/ahtapot-mark-128.png" width={34} height={34} alt="" />
          Lean Automation
        </Link>
        <nav className="nav-links" aria-label="Ana menü">
          {links ? (
            links.map((l) => (
              <Link key={l.href} href={l.href} aria-current={l.current ? "page" : undefined}>{l.label}</Link>
            ))
          ) : (
            <>
              <a href="#yolculuk">Nasıl çalışır</a>
              <a href="#panel">Platformlar</a>
              <a href="#kurallar">Kurallarımız</a>
              <Link href="/fiyatlar">Fiyatlar</Link>
              <Link href="/blog" className="nav-extra">Blog</Link>
            </>
          )}
        </nav>
        <div className="nav-cta">
          {authed ? (
            <>
              <button type="button" className="login" onClick={() => signOut({ callbackUrl: "/" })}>Çıkış yap</button>
              <Link className="btn btn-fill btn-sm" href="/dashboard">Panele git</Link>
            </>
          ) : (
            <>
              <Link className="login" href="/login">Giriş yap</Link>
              <Link className="btn btn-fill btn-sm" href="/register">Ücretsiz başla</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
