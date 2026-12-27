"use client";

import "./lean-theme.css";
import "./panel-skins.css";
import { cn } from "@/lib/utils";
import { leanFontClass } from "@/components/layout/lean-fonts";
import { useEnsureTheme } from "@/components/layout/theme";

/** Oturum doğrulanırken panel kabuğuyla aynı tema ve yazı tipiyle yükleniyor ekranı. */
export function LoadingScreen() {
  useEnsureTheme();
  return (
    <div className={cn("lean-dash", leanFontClass)}>
      <div className="min-h-screen flex items-center justify-center" role="status">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 rounded-2xl bg-violet-600 animate-pulse" aria-hidden="true" />
          <p className="ln-hint">Yükleniyor...</p>
        </div>
      </div>
    </div>
  );
}
