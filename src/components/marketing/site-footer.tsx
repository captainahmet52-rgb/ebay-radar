import Link from "next/link";
import { LogoMark } from "@/components/logo";
import { LANDING_PAGES } from "@/content/landing";
import { EBAY_PROFIT_PAGE } from "@/content/tools/ebay-profit";
import { LEGAL } from "@/lib/site";

const linkClass = "text-slate-500 hover:text-white transition-colors";

/** Herkese açık alt bilgi: pazar yeri sayfaları, blog ve yasal bağlantılar. Ana sayfa da kullanır. */
export function SiteFooter() {
  return (
    <footer className="relative z-10 px-8 md:px-16 py-8" style={{ borderTop: "1px solid rgba(255,255,255,0.04)" }}>
      <div className="max-w-7xl mx-auto flex flex-col gap-6">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-6">
          <div className="flex items-center gap-2">
            <LogoMark size={24} />
            <span className="font-bold text-slate-400 text-sm">Lean Automation</span>
          </div>
          <nav aria-label="Alt bilgi" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
            {LANDING_PAGES.map((p) => (
              <Link key={p.path} href={p.path} className={linkClass}>
                {p.navLabel}
              </Link>
            ))}
            <Link href={EBAY_PROFIT_PAGE.path} className={linkClass}>
              {EBAY_PROFIT_PAGE.navLabel}
            </Link>
            <Link href="/fiyatlar" className={linkClass}>
              Fiyatlar
            </Link>
            <Link href="/blog" className={linkClass}>
              Blog
            </Link>
          </nav>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-500">
          <Link href="/privacy" className="hover:text-white transition-colors">Gizlilik</Link>
          <Link href="/terms" className="hover:text-white transition-colors">Kullanım Şartları</Link>
          <span>
            Destek:{" "}
            <a href={`mailto:${LEGAL.supportEmail}`} className="text-slate-400 hover:text-white transition-colors">
              {LEGAL.supportEmail}
            </a>
          </span>
          <span>© {new Date().getFullYear()} Lean Automation</span>
        </div>
      </div>
    </footer>
  );
}
