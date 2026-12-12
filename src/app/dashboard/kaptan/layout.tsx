// Kaptan Paneli çerçevesi: yalnız Kaptan (operator) ve admin. Rol DB'den okunur (kaptanRoleOf).
import { Anchor } from "lucide-react";
import { auth } from "@/lib/auth";
import { kaptanRoleOf } from "@/lib/kaptan/access";
import { KaptanNav } from "./_components/kaptan-nav";

export default async function KaptanLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const role = session?.user?.id ? await kaptanRoleOf(session.user.id) : null;

  if (!role) {
    return (
      <div className="max-w-xl mx-auto mt-16 text-center space-y-2">
        <Anchor className="w-10 h-10 mx-auto text-slate-600" />
        <p className="font-semibold">Bu sayfa yalnız Kaptan ve yönetici içindir.</p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <KaptanNav />
      {children}
    </div>
  );
}
