import Link from "next/link";
import { Logo, LogoMark } from "@/components/logo";
import { LANDING_PAGES } from "@/content/landing";

/**
 * Herkese açık sayfaların (açılış sayfaları, blog) üst çubuğu.
 * Ana sayfadaki navbar ile aynı görünüm; sunucuda render edilir, oturum bilgisi okumaz.
 */
export function SiteHeader() {
  return (
    <nav
      aria-label="Ana menü"
      className="sticky top-0 z-30 flex items-center justify-between gap-2 px-4 sm:px-6 md:px-14 py-3 sm:py-4"
      style={{ background: "rgba(5,5,8,0.78)", backdropFilter: "blur(16px)", borderBottom: "1px solid rgba(255,255,255,0.05)" }}
    >
      <Link href="/" aria-label="Lean Automation ana sayfa" className="flex-shrink-0">
        <LogoMark size={36} className="sm:hidden" />
        <Logo size={38} className="hidden sm:flex" />
      </Link>
      <div className="hidden lg:flex items-center gap-7">
        {LANDING_PAGES.map((p) => (
          <Link key={p.path} href={p.path} className="text-slate-400 hover:text-white text-sm transition-colors duration-200">
            {p.navLabel}
          </Link>
        ))}
        <Link href="/fiyatlar" className="text-slate-400 hover:text-white text-sm transition-colors duration-200">
          Fiyatlar
        </Link>
        <Link href="/blog" className="text-slate-400 hover:text-white text-sm transition-colors duration-200">
          Blog
        </Link>
      </div>
      <div className="flex items-center gap-1 sm:gap-2.5">
        <Link href="/login" className="text-sm font-semibold px-3 sm:px-4 py-2 rounded-xl text-slate-300 hover:text-white transition-colors">
          Giriş Yap
        </Link>
        <Link
          href="/register"
          className="text-[13px] sm:text-sm font-bold px-3.5 sm:px-5 py-2.5 rounded-xl text-white whitespace-nowrap transition-transform hover:scale-[1.03]"
          style={{ background: "#7c3aed", boxShadow: "0 8px 24px rgba(124,58,237,0.4)" }}
        >
          Ücretsiz Başla
        </Link>
      </div>
    </nav>
  );
}
