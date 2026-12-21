"use client";

import { useEffect, useRef, useState } from "react";

const STEPS = [
  { t: "Rakip mağazada satış görüldü", d: "Büyük bir mağazanın sattığı ürünü fark ederiz.", state: "Rakipte satılıyor" },
  { t: "Depoya girdi", d: "Satış kanıtı ve Prime kontrolünden geçer.", state: "Depoda" },
  { t: "eBay ilanı açıldı", d: "Başlık, açıklama ve görseller hazır.", state: "İlanda" },
  { t: "Sipariş geldi", d: "Alıcı ürünü eBay'de satın alır.", state: "Sipariş var" },
  { t: "Amazon'dan alındı", d: "Sistem ürünü alıp alıcının adresine yollatır.", state: "Amazon'dan alındı" },
  { t: "Takip numarası eBay'e yüklendi", d: "Alıcı kargosunu eBay'den izler.", state: "Takip yüklendi" },
] as const;

const LAST = STEPS.length - 1;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/**
 * "Bir eBay ürününün yolculuğu": masaüstünde bölüm sabitlenir ve kaydırma ürün kartını adımlar boyunca
 * taşır (scroll-linked). Dar ekranda (<=819px) düz liste; adımlar görünür oldukça yanar.
 * Hareket azaltma: kart kaymaz, adımlar arasında solarak yer değiştirir.
 */
export function Journey() {
  const root = useRef<HTMLElement>(null);
  const steps = useRef<(HTMLLIElement | null)[]>([]);
  const [flat, setFlat] = useState(false);
  const [active, setActive] = useState(0);
  const [seen, setSeen] = useState<boolean[]>(() => STEPS.map((_, i) => i === 0));
  const [swapping, setSwapping] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(max-width:819px)");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const el = root.current;
    if (!el) return;
    setFlat(mq.matches);
    let io: IntersectionObserver | null = null;
    let ticking = false;
    let last = -1;
    let swapTimer = 0;

    const paint = (p: number) => {
      el.style.setProperty("--p", p.toFixed(4));
      const a = Math.min(LAST, Math.floor(p * LAST + 0.001));
      if (!reduce.matches) el.style.setProperty("--cp", p.toFixed(4));
      else if (a !== last) {
        const go = () => el.style.setProperty("--cp", String(a / LAST));
        if (last < 0) go();
        else {
          setSwapping(true);
          swapTimer = window.setTimeout(() => {
            go();
            setSwapping(false);
          }, 200);
        }
      }
      last = a;
      setActive(a);
    };
    const onScroll = () => {
      ticking = false;
      if (mq.matches) return;
      const r = el.getBoundingClientRect();
      const total = el.offsetHeight - window.innerHeight;
      paint(clamp((clamp(-r.top / total) - 0.05) / 0.88));
    };
    const request = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(onScroll);
      }
    };
    const layout = () => {
      setFlat(mq.matches);
      io?.disconnect();
      io = null;
      last = -1;
      if (!mq.matches) return onScroll();
      io = new IntersectionObserver(
        (es) =>
          es.forEach((e) => {
            if (!e.isIntersecting) return;
            const i = steps.current.indexOf(e.target as HTMLLIElement);
            setSeen((s) => s.map((x, k) => x || k === i));
            io?.unobserve(e.target);
          }),
        { threshold: 0.7 },
      );
      steps.current.forEach((s) => s && io?.observe(s));
    };

    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request);
    mq.addEventListener("change", layout);
    layout();
    return () => {
      window.removeEventListener("scroll", request);
      window.removeEventListener("resize", request);
      mq.removeEventListener("change", layout);
      io?.disconnect();
      window.clearTimeout(swapTimer);
    };
  }, []);

  return (
    <section className="journey" id="yolculuk" aria-labelledby="j-h" ref={root}>
      <div className="pin">
        <div className="wrap">
          <div className="sec-head">
            <h2 id="j-h">Bir eBay ürününün yolculuğu</h2>
            <p>Rakipte satılan bir ürün, altı adımda alıcının kapısına gider. Hepsini sistem yapar.</p>
          </div>
          <div className="track">
            <div className={`pcard${swapping ? " swap" : ""}`} aria-hidden="true">
              <div className="pcard-box">
                <svg viewBox="0 0 120 84" focusable="false">
                  <ellipse cx="60" cy="78" rx="42" ry="4.5" fill="#1B1340" opacity=".12" />
                  <path d="M18 30h84l-7 44a5 5 0 0 1-5 4H30a5 5 0 0 1-5-4z" fill="#A57BF0" />
                  <path d="M18 30h84l-2 12H20z" fill="#7B3FE4" opacity=".55" />
                  <rect x="12" y="16" width="96" height="16" rx="6" fill="#7B3FE4" />
                  <rect x="40" y="48" width="40" height="17" rx="4" fill="#fff" />
                  <rect x="46" y="54" width="22" height="3" rx="1.5" fill="#F2B705" />
                  <rect x="46" y="59" width="14" height="3" rx="1.5" fill="#CFC5EA" />
                  <rect x="48" y="21" width="24" height="6" rx="3" fill="#EFE8FD" />
                </svg>
                <span className="pstate">{STEPS[active].state}</span>
              </div>
            </div>
            <div className="line"><i /></div>
            <ol className="steps">
              {STEPS.map((s, i) => {
                const on = flat ? seen[i] : i <= active;
                const cur = !flat && i === active;
                return (
                  <li
                    key={s.t}
                    ref={(el) => {
                      steps.current[i] = el;
                    }}
                    className={`step${on ? " on" : ""}${cur ? " cur" : ""}`}
                  >
                    <span className="node" aria-hidden="true">{i + 1}</span>
                    <div>
                      <h3>{s.t}</h3>
                      <p>{s.d}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
