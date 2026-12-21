// Ana sayfa (2026-12 yeni tasarım): ahtapot sahnesi, ürün yolculuğu, platform panelleri.
// Sayfa sunucu bileşenidir; yalnız etkileşimli parçalar (nav, hero sahnesi, yolculuk, panel) istemcidedir.
// Meta etiketleri ve site geneli JSON-LD src/app/layout.tsx'te; SSS JSON-LD'si <Faq /> içinde.

import type { Viewport } from "next";
import "@/components/landing/landing.css";
import "@/components/landing/landing-extra.css";
import { bricolage, figtree } from "@/components/landing/fonts";
import { LandingNav } from "@/components/landing/landing-nav";
import { Hero } from "@/components/landing/hero";
import { Journey } from "@/components/landing/journey";
import { VideoSection } from "@/components/landing/video-section";
import { PanelPreview } from "@/components/landing/panel-preview";
import { Rules } from "@/components/landing/rules";
import { Guides } from "@/components/landing/guides";
import { Faq } from "@/components/landing/faq";
import { Cta, LandingFooter } from "@/components/landing/cta-footer";

export const viewport: Viewport = {
  themeColor: "#F6F4FB",
  width: "device-width",
  initialScale: 1,
};

// JS yoksa kutular, kollar ve panel dolumları gizli kalmasın.
const NO_JS_CSS =
  ".lp .arm{stroke-dashoffset:0!important}.lp .chip,.lp .mascot{opacity:1!important}" +
  ".lp .stg{opacity:1!important;transform:none!important}.lp .fill{width:var(--w)!important}" +
  ".lp .rgauge .fg{stroke-dashoffset:var(--off)!important}";

export default function LandingPage() {
  return (
    <div className={`lp js ${bricolage.variable} ${figtree.variable}`}>
      <noscript><style>{NO_JS_CSS}</style></noscript>
      <LandingNav />
      <main id="top">
        <Hero />
        <Journey />
        <VideoSection />
        <section className="sec panel-sec" id="panel" aria-labelledby="p-h">
          <div className="wrap">
            <div className="sec-head">
              <span className="eyebrow">Platformlar</span>
              <h2 id="p-h">Her platformun kendi paneli</h2>
              <p>Platformunu seç, sekmelerde mağazanın her gününü gez. Aşağıdaki sayılar örnektir.</p>
            </div>
            <PanelPreview />
          </div>
        </section>
        <Rules />
        <Guides />
        <Faq />
        <Cta />
      </main>
      <LandingFooter />
    </div>
  );
}
