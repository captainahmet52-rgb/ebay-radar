import Image from "next/image";
import { MarketingShell, MARKETING_VIEWPORT } from "@/components/marketing/marketing-shell";

export const viewport = MARKETING_VIEWPORT;

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <MarketingShell chrome="bare" className="auth">
      <div className="auth-wrap">
        <Image
          src="/brand/ahtapot-ana.webp"
          alt="Lean Automation maskotu ahtapot"
          width={120}
          height={120}
          priority
          className="auth-mascot"
        />
        {children}
      </div>
    </MarketingShell>
  );
}
