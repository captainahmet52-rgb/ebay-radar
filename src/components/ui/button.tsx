"use client";

import { motion, useReducedMotion, HTMLMotionProps } from "framer-motion";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "lg";

interface ButtonProps extends Omit<HTMLMotionProps<"button">, "children"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children?: React.ReactNode;
}

// "ln-ui-*" sınıfları panel içinde (.lean-dash) yeni tasarım belirteçlerini uygular;
// panel dışında (giriş, kayıt) Tailwind sınıfları aynen geçerli kalır.
const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "ln-ui-primary bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white shadow-lg shadow-violet-500/20",
  secondary:
    "ln-ui-secondary bg-slate-800 hover:bg-slate-700 text-white border border-slate-700/50",
  ghost:
    "ln-ui-ghost border border-white/10 hover:bg-white/5 text-slate-300 hover:text-white",
  danger:
    "ln-ui-danger bg-red-500/20 text-red-400 hover:bg-red-500/30 border border-red-500/20",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "px-3 py-1.5 text-sm rounded-lg",
  md: "px-4 py-2 text-sm rounded-xl",
  lg: "px-6 py-3 text-base rounded-xl",
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  className,
  children,
  ...props
}: ButtonProps) {
  // Hareket azaltma tercihinde ölçek animasyonu kapanır
  const reduceMotion = useReducedMotion();
  return (
    <motion.button
      whileTap={reduceMotion ? undefined : { scale: 0.97 }}
      whileHover={reduceMotion ? undefined : { scale: 1.01 }}
      disabled={disabled || loading}
      className={cn(
        "ln-ui-btn inline-flex items-center justify-center gap-2 font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed",
        variantClasses[variant],
        sizeClasses[size],
        className
      )}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </motion.button>
  );
}
