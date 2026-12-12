import type { ListingStatus } from "@/types";

export interface DoctorFields {
  status: ListingStatus | string;
  doctorAction?: string | null;
  doctorAt?: string | null;
  trafficAt?: string | null;
  sales30d?: number | null;
  createdAt?: string;
}

const MIN_AGE_MS = 7 * 24 * 3600 * 1000;

export function doctorLabel(l: DoctorFields): { text: string; cls: string; title: string } {
  if (l.doctorAction === "seo_title") {
    return { text: "Başlık yenilendi", cls: "bg-violet-500/15 text-violet-300", title: "İlan Doktoru başlık/özellikleri yeniledi" };
  }
  if (l.doctorAction === "price_nudge") {
    return { text: "Fiyat ayarlandı", cls: "bg-sky-500/15 text-sky-300", title: "İlan Doktoru fiyatı %3 düşürdü" };
  }
  if (l.doctorAction === "none") {
    return { text: "Tedavi yok", cls: "bg-slate-500/15 text-slate-400", title: "Fiyat tabanı nedeniyle tedavi uygulanamadı" };
  }
  if (!l.trafficAt) return { text: "—", cls: "text-slate-600", title: "Henüz trafik verisi yok" };
  if ((l.sales30d ?? 0) > 0) return { text: "Sağlıklı", cls: "bg-emerald-500/15 text-emerald-300", title: "Son 30 günde satış var" };
  const age = l.createdAt ? Date.now() - new Date(l.createdAt).getTime() : MIN_AGE_MS;
  if (age < MIN_AGE_MS) return { text: "Yeni", cls: "bg-slate-500/15 text-slate-400", title: "7 günden genç — izleniyor" };
  return { text: "İzleniyor", cls: "bg-amber-500/15 text-amber-300", title: "Satış yok — doktor sıraya aldı" };
}

export function DoctorChip(props: DoctorFields) {
  const c = doctorLabel(props);
  return (
    <span className={`text-xs px-2 py-1 rounded-full whitespace-nowrap ${c.cls}`} title={c.title}>
      {c.text}
    </span>
  );
}
