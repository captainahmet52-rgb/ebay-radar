"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { PlatformPills } from "./platform-pills";
import { PLATFORMS } from "./platforms";
import { ARMS, HERO_PLATFORMS } from "./hero-data";

const N = ARMS.length;
const CYCLE_MS = 2200; // kutu başına güncelleme aralığı
const PLATFORM_MS = 12000; // kullanıcı seçene kadar platform değişimi
const TRAVEL_MS = 850;
const SWAP_MS = 170;
const FLASH_MS = 1100;
const SIDES = ["l", "l", "l", "l", "r", "r", "r", "r"] as const;

const falses = () => Array<boolean>(N).fill(false);
const put = <T,>(a: T[], i: number, v: T) => a.map((x, k) => (k === i ? v : x));
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const initialTexts = (p: number) =>
  HERO_PLATFORMS[p].labels.map((lab, i) => ({ lab, msg: HERO_PLATFORMS[p].msgs[i][0] }));

function pathLen(p: SVGPathElement | null) {
  try {
    return p ? p.getTotalLength() : 0;
  } catch {
    return 0;
  }
}

/**
 * Platform seçici + ahtapot sahnesi. Platform kullanıcı tıklayana kadar kendiliğinden döner;
 * tıklayınca durur. Sahnedeki mesajlar ve sayılar örnektir (kutularda "örnek" etiketi var).
 * Hareket azaltma: yüzme/ölçek girişi CSS'te kapanır, solma ve çizgi çizimi kalır.
 */
export function HeroShowcase() {
  const [plat, setPlat] = useState(0);
  const [mascotIn, setMascotIn] = useState(false);
  const [shown, setShown] = useState(falses);
  const [fading, setFading] = useState(falses);
  const [flash, setFlash] = useState(falses);
  const [texts, setTexts] = useState(() => initialTexts(0));

  const stage = useRef<HTMLDivElement>(null);
  const arms = useRef<(SVGPathElement | null)[]>([]);
  const dots = useRef<(SVGCircleElement | null)[]>([]);
  const platRef = useRef(0);
  const picked = useRef(false);
  const msgIdx = useRef<number[]>(Array(N).fill(0));
  const timers = useRef<number[]>([]);
  const intervals = useRef<number[]>([]);
  const autoId = useRef(0);
  const raf = useRef(0);

  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  }, []);

  const swap = useCallback(
    (i: number, lab: string, msg: string) => {
      setFading((f) => put(f, i, true));
      later(() => {
        setTexts((t) => put(t, i, { lab, msg }));
        setFading((f) => put(f, i, false));
      }, SWAP_MS);
      setFlash((f) => put(f, i, true));
      later(() => setFlash((f) => put(f, i, false)), FLASH_MS);
    },
    [later],
  );

  /** Kolu baştan çizer (stroke-dashoffset). Kol gizliyse (dar ekran) uzunluk 0'dır, atlanır. */
  const draw = useCallback(
    (i: number, delay: number, seconds: number) => {
      later(() => {
        const p = arms.current[i];
        const L = pathLen(p);
        if (!p || !L) return;
        p.style.transition = "none";
        p.style.strokeDasharray = String(L);
        p.style.strokeDashoffset = String(L);
        p.getBoundingClientRect(); // yeniden akış: geçişin sıfırdan başlaması için
        p.style.transition = `stroke-dashoffset ${seconds}s cubic-bezier(.4,0,.2,1)`;
        p.style.strokeDashoffset = "0";
      }, delay);
    },
    [later],
  );

  const choose = useCallback(
    (k: number) => {
      platRef.current = k;
      setPlat(k);
      msgIdx.current = Array(N).fill(0);
      const P = HERO_PLATFORMS[k];
      P.labels.forEach((lab, i) => swap(i, lab, P.msgs[i][0]));
      ARMS.forEach((_, i) => draw(i, i * 55, 0.6));
    },
    [swap, draw],
  );

  const onPick = (i: number) => {
    picked.current = true;
    window.clearInterval(autoId.current);
    choose(i);
  };

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const gap = reduce ? 70 : 140;
    const t0 = reduce ? 250 : 500;
    let inView = true;
    let n = 0;

    const io = new IntersectionObserver((e) => {
      inView = e[0].isIntersecting;
    }, { threshold: 0.1 });
    if (stage.current) io.observe(stage.current);

    const travel = (i: number, done: () => void) => {
      const p = arms.current[i];
      const d = dots.current[i];
      const L = pathLen(p);
      if (!p || !d || !L || !p.getBoundingClientRect().width) return done();
      d.style.opacity = "1";
      const start = performance.now();
      const step = (t: number) => {
        const k = clamp((t - start) / TRAVEL_MS);
        const e = k * k * (3 - 2 * k);
        const pt = p.getPointAtLength(L * e);
        d.setAttribute("transform", `translate(${pt.x} ${pt.y})`);
        if (k < 1) raf.current = requestAnimationFrame(step);
        else {
          d.style.opacity = "0";
          done();
        }
      };
      step(start);
    };

    const update = (i: number) => {
      const P = HERO_PLATFORMS[platRef.current];
      msgIdx.current[i] = (msgIdx.current[i] + 1) % P.msgs[i].length;
      swap(i, P.labels[i], P.msgs[i][msgIdx.current[i]]);
    };

    const cycle = () => {
      intervals.current.push(
        window.setInterval(() => {
          if (!inView || document.hidden) return;
          const i = n++ % N;
          travel(i, () => update(i));
        }, CYCLE_MS),
      );
      if (picked.current) return;
      autoId.current = window.setInterval(() => {
        if (!inView || document.hidden || picked.current) return;
        choose((platRef.current + 1) % HERO_PLATFORMS.length);
      }, PLATFORM_MS);
      intervals.current.push(autoId.current);
    };

    raf.current = requestAnimationFrame(() => setMascotIn(true));
    ARMS.forEach((_, i) => {
      const t = t0 + i * gap;
      draw(i, t, reduce ? 0.5 : 0.8);
      later(() => setShown((s) => put(s, i, true)), t + (reduce ? 350 : 650));
    });
    later(cycle, t0 + N * gap + 1200);

    return () => {
      io.disconnect();
      cancelAnimationFrame(raf.current);
      timers.current.forEach(window.clearTimeout);
      intervals.current.forEach(window.clearInterval);
      timers.current = [];
      intervals.current = [];
    };
  }, [choose, draw, later, swap]);

  return (
    <>
      <PlatformPills label="Platform seç" value={plat} onPick={onPick} />

      <div className="stage" ref={stage} role="group" aria-label="Sistemin sekiz işi ve anlık durumları (örnek akış)">
        <svg className="arms" viewBox="0 0 1000 540" aria-hidden="true" focusable="false">
          {ARMS.map((a, i) => (
            <path
              key={i}
              ref={(el) => {
                arms.current[i] = el;
              }}
              className="arm"
              data-c={a.c}
              style={{ stroke: `var(--${a.c})` }}
              d={a.d}
            />
          ))}
          <g className="pdots">
            {ARMS.map((a, i) => (
              <circle
                key={i}
                ref={(el) => {
                  dots.current[i] = el;
                }}
                className="pdot"
                r="6"
                style={{ fill: `var(--${a.c})` }}
              />
            ))}
          </g>
        </svg>

        <div className={`mascot${mascotIn ? " in" : ""}`}>
          <Image
            src="/brand/ahtapot-ana.webp"
            width={639}
            height={639}
            alt="Kaptan şapkalı mor ahtapot maskotu"
            priority
            sizes="(max-width: 819px) 230px, 250px"
          />
        </div>

        <div className="chips">
          {texts.map((t, i) => (
            <div
              key={i}
              className={`chip ${SIDES[i]} c${i % 4}${shown[i] ? " in" : ""}${flash[i] ? " flash" : ""}`}
              data-c={ARMS[i].c}
            >
              <div className="chip-h">
                <i />
                <span className="lab" style={{ opacity: fading[i] ? 0 : 1 }}>{t.lab}</span>
                <span className="ex">örnek</span>
              </div>
              <span className="msg" style={{ opacity: fading[i] ? 0 : 1 }}>{t.msg}</span>
            </div>
          ))}
        </div>
      </div>
      <p className="ex-note" aria-live="polite">
        {PLATFORMS[plat].soon
          ? `${PLATFORMS[plat].name} yakında: bu akış hazırlanıyor, sahnede gösterilenler örnektir.`
          : "Örnek akış: sahnedeki sayılar ve mesajlar gösterim amaçlıdır."}
      </p>
    </>
  );
}
