"use client";

import Image from "next/image";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

const FLOAT_Y = [0, -8, 0];

/**
 * Hero maskotu: laptopta çalışan ahtapot. Yumuşak mor ışık + hafif süzülme;
 * prefers-reduced-motion açıkken süzülme kapanır. Konumu üst öğe (relative) belirler.
 */
export function HeroMascot({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  return (
    <div className={cn("pointer-events-none select-none", className)}>
      <div
        aria-hidden
        className="absolute inset-0 -z-10 scale-150 rounded-full"
        style={{ background: "radial-gradient(circle, rgba(124,58,237,0.42), transparent 68%)", filter: "blur(22px)" }}
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={reduce ? { opacity: 1, scale: 1 } : { opacity: 1, scale: 1, y: FLOAT_Y }}
        transition={
          reduce
            ? { duration: 0.4 }
            : { opacity: { duration: 0.6, delay: 0.3 }, scale: { duration: 0.6, delay: 0.3 }, y: { duration: 4.5, repeat: Infinity, ease: "easeInOut" } }
        }
      >
        <Image
          src="/brand/ahtapot-laptop.webp"
          alt="Lean Automation maskotu ahtapot"
          width={640}
          height={640}
          priority
          sizes="(min-width: 1024px) 128px, 64px"
          className="h-auto w-full drop-shadow-[0_12px_28px_rgba(124,58,237,0.45)]"
        />
      </motion.div>
    </div>
  );
}
