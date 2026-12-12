"use client";

// "Bir satışın yolculuğu" — eBay satışı → Telegram → Kendin Gönder → takip → alıcı
// mesajı. Telefondaki mesaj metinleri sistemin gerçekten gönderdiği şablonlarla
// aynı (worker/jobs/poll-orders.ts + src/lib/ebay/buyer-messages.ts telegramText).
// Adımlar kendiliğinden ilerler; kullanıcı bir adıma tıklarsa ya da
// prefers-reduced-motion açıksa otomatik ilerleme durur.

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ShieldCheck } from "lucide-react";
import { LogoMark } from "@/components/logo";

const EASE = [0.19, 1, 0.22, 1] as const;
const STEP_MS = 4200;

const STEPS = [
  {
    title: "Satış düşer, telefonun titrer",
    desc: "eBay'de sipariş gelince sistem yakalar, doğru ürünle eşleştirir ve Telegram'dan anında haber verir. Panele girmeden bilirsin.",
    chips: ["Sipariş yakalandı", "Ürünle eşleşti", "Telegram bildirimi"],
  },
  {
    title: "Kendin Gönder: kendi Amazon hesabınla",
    desc: "Chrome eklentisi alıcı adresini Amazon hesabına ekler, ürünü \"Şimdi Al\" ile açar, ödeme sayfasında ad ve posta kodunu doğrular. Son tık istersen senin.",
    chips: ["Adres eklendi", "Ad + posta kodu doğru", "Çift alım yok"],
  },
  {
    title: "Takip kodu kendini yazar",
    desc: "Amazon kargoya verince eklenti takip numarasını okur ve eBay siparişine yükler. Kopyala-yapıştır yok.",
    chips: ["TBA318406221000", "eBay'e yüklendi"],
  },
  {
    title: "Alıcı sorusuna 15 dakikada cevap",
    desc: "Kargo, stok, beden gibi basit sorular AI ile otomatik cevaplanır. İade ve şikâyet asla otomatiğe bağlanmaz; doğrudan sana iletilir.",
    chips: ["Basit soru → otomatik", "İade / şikâyet → sana"],
  },
] as const;

// Telefondaki mesajlar: showAt = hangi adımdan itibaren görünür
const MESSAGES = [
  {
    showAt: 0,
    time: "14:02",
    text: "🛒 Yeni eBay satışı — $34.99\nSipariş: 08-12345-67890\nPanelden Amazon siparişini ver (eklenti → Kendin Gönder).",
  },
  {
    showAt: 3,
    time: "16:41",
    text: "✅ eBay (sagehome) — otomatik cevaplandı (Kargo sorusu)\nAlıcı: jen_k82\nMesaj: Will this arrive before Friday?\nCevap: Hi Jen! It ships with tracking and should arrive Thursday. Thanks for your order!",
  },
  {
    showAt: 3,
    time: "17:05",
    text: "⚠️ eBay (sagehome) — SENİN cevabın gerekiyor: İADE / İPTAL\nAlıcı: mark_t\nMesaj: I ordered the wrong color, can I return it?",
  },
] as const;

function Phone({ step }: { step: number }) {
  const visible = MESSAGES.filter((m) => step >= m.showAt);
  return (
    <div
      className="relative mx-auto w-[300px] sm:w-[320px] rounded-[44px] p-2.5"
      style={{ background: "#16141f", border: "1px solid rgba(255,255,255,0.12)", boxShadow: "0 50px 100px rgba(0,0,0,0.6), 0 0 90px rgba(124,58,237,0.16)" }}
    >
      <div className="rounded-[36px] overflow-hidden h-[560px] flex flex-col" style={{ background: "#0e1621" }}>
        {/* Üst çubuk */}
        <div className="flex items-center gap-3 px-4 pt-7 pb-3" style={{ background: "#17212b" }}>
          <div className="h-9 w-9 rounded-full flex items-center justify-center" style={{ background: "#241b3d" }}>
            <LogoMark size={22} />
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-white leading-tight">Lean Automation</p>
            <p className="text-[11px] text-sky-300/80">bot</p>
          </div>
        </div>

        {/* Sohbet */}
        <div className="flex-1 flex flex-col justify-end gap-2.5 px-3 pb-4 overflow-hidden" aria-live="polite">
          <AnimatePresence initial={false}>
            {visible.map((m, i) => (
              <motion.div
                key={m.time}
                layout
                initial={{ opacity: 0, y: 14, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.2 } }}
                transition={{ duration: 0.45, delay: m.showAt > 0 ? i * 0.35 : 0, ease: EASE }}
                className="max-w-[92%] rounded-2xl rounded-bl-md px-3 py-2"
                style={{ background: "#182533" }}
              >
                <p className="text-[12.5px] leading-[1.45] text-slate-100 whitespace-pre-line break-words">{m.text}</p>
                <p className="text-[10px] text-slate-500 text-right mt-1 tabular-nums">{m.time}</p>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

export function SaleJourney() {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(true);

  useEffect(() => {
    if (!auto || reduce) return;
    const t = setTimeout(() => setStep((s) => (s + 1) % STEPS.length), STEP_MS);
    return () => clearTimeout(t);
  }, [step, auto, reduce]);

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-12 lg:gap-16 items-center">
      <div className="order-2 lg:order-1">
        <Phone step={step} />
      </div>

      <div className="order-1 lg:order-2">
        <p className="flex items-start gap-2.5 text-sm text-emerald-200/90 rounded-2xl px-4 py-3 mb-6"
          style={{ background: "rgba(16,185,129,0.08)", border: "1px solid rgba(16,185,129,0.25)" }}>
          <ShieldCheck className="h-4 w-4 flex-shrink-0 mt-0.5 text-emerald-400" />
          <span>
            Bu yolculuk güvenli başlar: her ilan yayından önce <b className="text-white">VeRO kalkanından</b> geçer.
            Korumalı markalar otomatik durdurulur, hesabın riske girmez.
          </span>
        </p>

        <ol className="space-y-2">
          {STEPS.map((s, i) => {
            const isActive = i === step;
            return (
              <li key={s.title}>
                <button
                  type="button"
                  onClick={() => { setStep(i); setAuto(false); }}
                  aria-current={isActive ? "step" : undefined}
                  className="w-full text-left rounded-2xl px-5 py-4 transition-colors duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400"
                  style={{
                    background: isActive ? "rgba(124,58,237,0.12)" : "transparent",
                    border: `1px solid ${isActive ? "rgba(167,139,250,0.45)" : "rgba(255,255,255,0.06)"}`,
                  }}
                >
                  <div className="flex items-baseline gap-4">
                    <span className="font-display display-wide font-extrabold tabular-nums text-lg"
                      style={{ color: isActive ? "#c4b5fd" : "#64748b" }}>
                      {i + 1}
                    </span>
                    <span className={`font-bold text-base md:text-lg ${isActive ? "text-white" : "text-slate-400"}`}>
                      {s.title}
                    </span>
                  </div>

                  {/* Açılan gövde — grid-rows ile yükseklik animasyonu */}
                  <div className="grid transition-[grid-template-rows] duration-500"
                    style={{ gridTemplateRows: isActive ? "1fr" : "0fr", transitionTimingFunction: "cubic-bezier(0.19,1,0.22,1)" }}>
                    <div className="overflow-hidden">
                      <p className="text-slate-300 text-sm leading-relaxed mt-3 pl-8 max-w-[56ch]">{s.desc}</p>
                      <div className="flex flex-wrap gap-1.5 mt-3 pl-8">
                        {s.chips.map((c) => (
                          <span key={c} className="text-[11px] font-semibold rounded-full px-2.5 py-1 text-violet-200"
                            style={{ background: "rgba(124,58,237,0.16)", border: "1px solid rgba(167,139,250,0.3)" }}>
                            {c}
                          </span>
                        ))}
                      </div>
                      {/* Otomatik ilerleme çubuğu. reduced-motion'da CSS ile gizlenir —
                          JS'teki reduce değeri sunucuda bilinmediği için render'a
                          koşul yapılırsa hydration uyuşmazlığı çıkar. */}
                      {isActive && auto && (
                        <div className="journey-track mt-4 ml-8 h-[2px] rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.08)" }}>
                          <div key={step} className="h-full journey-progress" style={{ background: "#a78bfa", animationDuration: `${STEP_MS}ms` }} />
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
