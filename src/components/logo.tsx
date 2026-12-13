import Image from "next/image";
import { cn } from "@/lib/utils";

interface LogoMarkProps {
  size?: number;
  className?: string;
}

/** Marka işareti: kaptan şapkalı mor ahtapot. 64px üstünde 256'lık kaynak kullanılır (retina netliği). */
export function LogoMark({ size = 40, className }: LogoMarkProps) {
  const src = size > 64 ? "/brand/ahtapot-mark-256.png" : "/brand/ahtapot-mark-128.png";
  return (
    <Image
      src={src}
      alt="Lean Automation"
      width={size}
      height={size}
      className={cn("object-contain", className)}
    />
  );
}

interface LogoProps {
  size?: number;
  /** Logonun yanındaki LEAN / AUTOMATION yazısını göster. */
  withText?: boolean;
  className?: string;
}

export function Logo({ size = 40, withText = true, className }: LogoProps) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <LogoMark size={size} className="flex-shrink-0" />
      {withText && (
        <div className="leading-none">
          <p className="font-black text-white text-sm tracking-[0.22em]">LEAN</p>
          <p className="text-violet-400 text-[10px] tracking-[0.22em] mt-1">AUTOMATION</p>
        </div>
      )}
    </div>
  );
}
