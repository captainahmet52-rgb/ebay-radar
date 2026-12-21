import Image from "next/image";
import Link from "next/link";
import { MarketingShell } from "@/components/marketing/marketing-shell";

export default function NotFound() {
  return (
    <MarketingShell>
      <section className="wrap mk-404">
        <Image src="/brand/ahtapot-dusunuyor.webp" width={640} height={640} alt="Düşünen mor ahtapot maskotu" priority sizes="220px" />
        <div>
          <p className="mk-404-code" aria-hidden="true">404</p>
          <h1>Sayfa bulunamadı</h1>
          <Link href="/" className="btn btn-fill">Ana Sayfaya Dön</Link>
        </div>
      </section>
    </MarketingShell>
  );
}
