"use client";

// Koç raporları: her akşam 20:00 (İstanbul) üretilir, Telegram'a gelir; geçmişi burada.
import { useEffect, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { CARD } from "../_components/ui";
import { errText, requestJson } from "../_components/client";

interface Report {
  id: string;
  day: string;
  text: string;
  sentAt: string | null;
}

interface CoachPayload {
  reports: Report[];
  today: { calls: number; openLeads: number; sold: number };
}

const PREVIEW_CHARS = 280;

function ReportItem({ report }: { report: Report }) {
  const [open, setOpen] = useState(false);
  const long = report.text.length > PREVIEW_CHARS;
  const shown = open || !long ? report.text : `${report.text.slice(0, PREVIEW_CHARS).trimEnd()}…`;
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-3 space-y-1">
      <p className="text-xs font-bold text-fuchsia-300">{report.day}</p>
      <p className="text-sm text-slate-200 whitespace-pre-wrap">{shown}</p>
      {long && (
        <button onClick={() => setOpen((v) => !v)} className="text-xs font-bold text-slate-400 underline">
          {open ? "Kapat" : "Tamamını oku"}
        </button>
      )}
    </div>
  );
}

export function CoachReports() {
  const [data, setData] = useState<CoachPayload | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    requestJson<CoachPayload>("/api/partner/coach")
      .then(setData)
      .catch((e) => setErr(errText(e, "Raporlar yüklenemedi")));
  }, []);

  return (
    <section className={`${CARD} space-y-3`}>
      <h2 className="text-sm font-black uppercase tracking-wide text-slate-300 inline-flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-fuchsia-400" /> Koç raporları
      </h2>
      {err && <p className="text-sm text-rose-300">{err}</p>}
      {!data && !err && (
        <p className="text-sm text-slate-500 inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
        </p>
      )}
      {data && (
        <>
          <p className="text-xs text-slate-500">
            Şu an: {data.today.calls} görüşme · {data.today.sold} satış · elinde {data.today.openLeads} numara. Rapor her akşam 20:00&apos;de Telegram&apos;a gelir.
          </p>
          {data.reports.length === 0 ? (
            <p className="text-sm text-slate-500 rounded-lg border border-dashed border-slate-800 px-3 py-4 text-center">
              Henüz rapor yok. İlk rapor bu akşam 20:00&apos;de oluşur (Telegram bağlıysa oraya da gelir).
            </p>
          ) : (
            data.reports.map((r) => <ReportItem key={r.id} report={r} />)
          )}
        </>
      )}
    </section>
  );
}
