"use client";

// AI Stüdyo vitrini — tedarikçinin tek fotoğrafı ↔ AI çekimi, sürüklenebilir
// önce/sonra karşılaştırma. Görseller public/showcase/ (Higgsfield ile üretildi;
// "önce" görseli bilerek sıradan bir tedarikçi fotoğrafı gibi çekildi).
// Erişilebilirlik: kaydırıcı gerçek bir <input type="range">, klavyeyle de çalışır.

import { useState } from "react";
import Image from "next/image";
import { motion } from "framer-motion";
import { ChevronsLeftRight, Clapperboard, Megaphone } from "lucide-react";

const EASE = [0.19, 1, 0.22, 1] as const;

const SHOTS = [
  { key: "studio", label: "Stüdyo", src: "/showcase/studio.webp", alt: "Seramik masa lambası, koyu fonda yumuşak ışıklı stüdyo çekimi" },
  { key: "lifestyle", label: "Yaşam", src: "/showcase/lifestyle.webp", alt: "Aynı lamba, akşam ışığında ceviz komodin üzerinde yatak odası çekimi" },
  { key: "detail", label: "Detay", src: "/showcase/detail.webp", alt: "Lambanın yivli seramik gövdesi ve pirinç zincirinin yakın çekimi" },
] as const;

export function AiShowcase() {
  const [shot, setShot] = useState(0);
  const [pos, setPos] = useState(48);
  const active = SHOTS[shot];

  return (
    <div className="grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] gap-10 lg:gap-14 items-center">
      {/* Karşılaştırma sahnesi */}
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-60px" }}
        transition={{ duration: 0.7, ease: EASE }}
        className="relative mx-auto w-full max-w-[520px] aspect-[4/5] rounded-[28px] overflow-hidden select-none"
        style={{ border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 40px 90px rgba(0,0,0,0.55)" }}
      >
        {/* Sonra (AI) — alt katman */}
        <Image
          key={active.key}
          src={active.src}
          alt={active.alt}
          fill
          sizes="(min-width: 1024px) 520px, 92vw"
          className="object-cover showcase-fade"
        />
        {/* Önce (tedarikçi) — üst katman, soldan kırpılır */}
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
          <Image
            src="/showcase/before.webp"
            alt="Tedarikçinin sıradan ürün fotoğrafı: gri duvar önünde flaşla çekilmiş lamba"
            fill
            sizes="(min-width: 1024px) 520px, 92vw"
            className="object-cover"
            priority={false}
          />
        </div>

        {/* Etiketler */}
        <span className="absolute top-4 left-4 rounded-full px-3 py-1 text-[11px] font-bold text-slate-900 bg-white/85">
          Tedarikçi fotoğrafı
        </span>
        <span className="absolute top-4 right-4 rounded-full px-3 py-1 text-[11px] font-bold text-white"
          style={{ background: "#7c3aed" }}>
          AI · {active.label}
        </span>

        {/* Ayraç + tutamaç */}
        <div className="absolute inset-y-0 pointer-events-none" style={{ left: `${pos}%` }} aria-hidden>
          <div className="absolute inset-y-0 -translate-x-1/2 w-[2px] bg-white/90" />
          <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-white text-slate-900 flex items-center justify-center shadow-xl">
            <ChevronsLeftRight className="h-5 w-5" />
          </div>
        </div>

        <input
          type="range"
          min={0}
          max={100}
          value={pos}
          onChange={(e) => setPos(Number(e.target.value))}
          aria-label="Önce ve sonra fotoğrafını karşılaştır"
          className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
        />
      </motion.div>

      {/* Anlatı */}
      <div>
        <h3 className="font-display display-wide text-white font-extrabold leading-[1.08]"
          style={{ fontSize: "clamp(1.6rem, 2.6vw, 2.2rem)", textWrap: "balance" }}>
          Tedarikçinin tek fotoğrafı girer. Satan üç fotoğraf çıkar.
        </h3>
        <p className="text-slate-300 mt-4 leading-relaxed max-w-[52ch]">
          Soldaki fotoğraf sistemin aldığı ham görsel; sağdakiler AI&apos;nin aynı ürünle ürettiği
          ilan setinden. Ortadaki çizgiyi sürükle, farkı kendin gör.
        </p>

        <div className="mt-7 flex gap-3" role="tablist" aria-label="AI çekim türü">
          {SHOTS.map((s, i) => (
            <button
              key={s.key}
              role="tab"
              aria-selected={i === shot}
              onClick={() => setShot(i)}
              className="group relative w-[88px] sm:w-[104px] aspect-[4/5] rounded-2xl overflow-hidden transition-transform duration-300 hover:-translate-y-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400"
              style={{
                border: i === shot ? "2px solid #a78bfa" : "1px solid rgba(255,255,255,0.12)",
                opacity: i === shot ? 1 : 0.7,
              }}
            >
              <Image src={s.src} alt="" fill sizes="104px" className="object-cover" />
              <span className="absolute inset-x-0 bottom-0 py-1.5 text-[11px] font-bold text-white text-center"
                style={{ background: "linear-gradient(transparent, rgba(0,0,0,0.75))" }}>
                {s.label}
              </span>
            </button>
          ))}
        </div>

        <ul className="mt-9 space-y-5" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}>
          {[
            { icon: Clapperboard, title: "Konuşan UGC videosu", desc: "Bir oyuncu fotoğrafı yükle; AI ürünü eline verir, doğal İngilizce konuşmayı yazar, seslendirir. Video başına kredi, başarısız üretimde otomatik iade." },
            { icon: Megaphone, title: "Meta kampanya taslağı", desc: "Ürünü önce araştırır, sonra reklam başlığını, metinleri ve hedef kitleyi yazar. Kopyala, yapıştır, yayınla." },
          ].map(({ icon: Icon, title, desc }) => (
            <li key={title} className="flex gap-4 pt-5">
              <Icon className="h-5 w-5 text-violet-300 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-white font-bold">{title}</p>
                <p className="text-slate-400 text-sm leading-relaxed mt-1 max-w-[52ch]">{desc}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
