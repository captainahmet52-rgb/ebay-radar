"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import useSWR from "swr";
import { Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fetcher } from "@/lib/fetcher";

interface SharedStores { stores: { ownerId: string; name: string }[]; viewing: string | null }

/** Girişin açtığı sayfalar: başka mağazaya bakılmıyorsa şerit yalnız buralarda görünür. */
const ENTRY_PAGES = ["/dashboard", "/dashboard/stores"];

/** Seninle paylaşılan mağazayı açar; açıkken her sayfada hangi mağazaya bakıldığını söyler. */
export function SharedStoreBar() {
  const pathname = usePathname();
  const { data } = useSWR<SharedStores>("/api/shared-store", fetcher, { revalidateOnFocus: false });
  const [busy, setBusy] = useState(false);
  if (!data || data.stores.length === 0) return null;
  if (!data.viewing && !ENTRY_PAGES.includes(pathname)) return null;

  async function open(ownerId: string | null) {
    setBusy(true);
    try {
      const res = await fetch("/api/shared-store", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerId }),
      });
      if (!res.ok) throw new Error();
      window.location.href = "/dashboard"; // tam yenileme: önceki mağazanın verisi ekranda kalmasın
    } catch {
      alert("Mağaza değiştirilemedi. Tekrar dene.");
      setBusy(false);
    }
  }

  const shown = data.viewing ? data.stores.filter((s) => s.ownerId === data.viewing) : data.stores;
  return (
    <div role="status" className="mb-4 space-y-2 rounded-2xl border border-violet-500/40 bg-violet-500/15 px-4 py-3">
      {shown.map((s) => (
        <div key={s.name} className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p className="flex min-w-0 items-center gap-2">
            <Store className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
            <span className="break-words">
              <b>{s.name}</b> {data.viewing ? "mağazasına bakıyorsun. Yalnız görüntüleme, değişiklik yapılmaz." : "mağazası seninle paylaşıldı."}
            </span>
          </p>
          <Button size="sm" loading={busy} onClick={() => open(data.viewing ? null : s.ownerId)}>
            {data.viewing ? "Kendi panelime dön" : "Mağazayı aç"}
          </Button>
        </div>
      ))}
    </div>
  );
}
