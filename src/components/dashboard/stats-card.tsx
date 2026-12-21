"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { TrendingUp, TrendingDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface StatsCardProps {
  title: string;
  value: number | string;
  prefix?: string;
  suffix?: string;
  /** Kartın altındaki açıklama (ör. "Son 30 günün satış tutarı"). */
  hint?: string;
  change?: number;
  icon: React.ReactNode;
  color?: "violet" | "blue" | "green" | "amber";
  delay?: number;
}

// Tasarımın ikon rozeti tonları (lean-theme.css: ib-*)
const toneClass = {
  violet: "ib-o",
  blue: "ib-s",
  green: "ib-t",
  amber: "ib-c",
} as const;

function useCountUp(target: number, duration = 1500) {
  const [count, setCount] = useState(0);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    const start = performance.now();
    const animate = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(elapsed / duration, 1);
      // ease-out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      setCount(Math.floor(eased * target));
      if (progress < 1) {
        frameRef.current = requestAnimationFrame(animate);
      } else {
        setCount(target);
      }
    };
    frameRef.current = requestAnimationFrame(animate);
    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, [target, duration]);

  return count;
}

export function StatsCard({
  title,
  value,
  prefix = "",
  suffix = "",
  hint,
  change,
  icon,
  color = "violet",
  delay = 0,
}: StatsCardProps) {
  const numericValue = typeof value === "number" ? value : 0;
  const counted = useCountUp(numericValue);
  // Tam sayı düz (71), küsuratlı tutar iki hane ($1,840.50)
  const displayValue =
    typeof value === "number"
      ? counted.toLocaleString("en-US", Number.isInteger(counted) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : value;

  // Hareket azaltma tercihinde de sayaç ve solma çalışır; yalnız kayma (y) kapanır (CSS değil, kısa süre)
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay }}
      className="ln-card ln-kpi"
    >
      <span className="ln-lb">
        <span className={cn("ln-ic", toneClass[color])} aria-hidden="true">{icon}</span>
        {title}
      </span>
      <span className="ln-v">
        {prefix}
        {displayValue}
        {suffix}
      </span>
      {change !== undefined && (
        <span
          className={cn("ln-pill w-fit", change >= 0 ? "ln-p-ok" : "ln-p-bad")}
        >
          {change >= 0 ? <TrendingUp className="h-3 w-3" aria-hidden="true" /> : <TrendingDown className="h-3 w-3" aria-hidden="true" />}
          {change >= 0 ? "+" : ""}
          {change.toFixed(1)}%
        </span>
      )}
      {hint && <span className="ln-sub">{hint}</span>}
    </motion.div>
  );
}
