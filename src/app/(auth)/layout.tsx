import Image from "next/image";
import Link from "next/link";
import { Logo } from "@/components/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center px-4 pb-6 pt-20 sm:p-4 relative overflow-hidden">
      {/* Background blobs */}
      <div className="absolute top-0 left-1/3 w-[500px] h-[500px] bg-violet-600/10 rounded-full blur-[100px] pointer-events-none" />
      <div className="absolute bottom-0 right-1/3 w-[400px] h-[400px] bg-blue-600/8 rounded-full blur-[80px] pointer-events-none" />

      {/* Logo top-left */}
      <Link href="/" className="absolute top-4 left-4 sm:top-6 sm:left-6 hover:opacity-80 transition-opacity">
        <Logo size={32} />
      </Link>

      <div className="w-full max-w-sm relative z-10">
        <Image
          src="/brand/ahtapot-ana.webp"
          alt="Lean Automation maskotu ahtapot"
          width={120}
          height={120}
          priority
          className="mx-auto mb-2 h-[88px] w-[88px] sm:h-[120px] sm:w-[120px] object-contain drop-shadow-[0_10px_24px_rgba(124,58,237,0.4)]"
        />
        {children}
      </div>
    </div>
  );
}
