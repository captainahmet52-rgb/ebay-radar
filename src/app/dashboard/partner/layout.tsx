// Partner Paneli çerçevesi: yalnız affiliate (isAffiliate) ve admin. Yetki DB'den okunur (partnerOf).
import { Handshake } from "lucide-react";
import { auth } from "@/lib/auth";
import { partnerOf } from "@/lib/partner/access";
import { PartnerNav } from "./_components/partner-nav";

export default async function PartnerLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const partner = session?.user?.id ? await partnerOf(session.user.id) : null;

  if (!partner) {
    return (
      <div className="max-w-xl mx-auto mt-16 text-center space-y-2">
        <Handshake className="w-10 h-10 mx-auto text-slate-600" />
        <p className="font-semibold">Bu sayfa yalnız partnerler içindir.</p>
        <p className="text-sm text-slate-400">Partner olmak için canlı destekten bize yaz.</p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <PartnerNav ratePct={partner.ratePct} />
      {children}
    </div>
  );
}
