// "Günün kuralları" yan kartı — sabit metin.
import { ListChecks } from "lucide-react";
import { CARD } from "../_components/ui";

const RULES = [
  "Müşteri yazınca 5 dakika içinde dön.",
  "Her konuşma bir sonraki adımla biter (ne zaman, kim arayacak).",
  "2 gün sessiz kalanı dürt.",
  "Randevu ve satışı panelde işaretle.",
  "20:00'de koç raporu Telegram'ına gelir.",
];

export function RulesCard() {
  return (
    <aside className={`${CARD} space-y-3`}>
      <h2 className="text-sm font-black uppercase tracking-wide text-slate-300 inline-flex items-center gap-2">
        <ListChecks className="w-4 h-4 text-fuchsia-400" /> Günün kuralları
      </h2>
      <ol className="space-y-2 text-sm text-slate-300 list-decimal pl-5">
        {RULES.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ol>
      <p className="text-[11px] text-slate-500 border-t border-slate-800 pt-3">
        Not: WhatsApp yazışmaları şimdilik panele düşmüyor (eklenti yok). Konuşmanın özetini sonuç notuna kendin yaz.
      </p>
    </aside>
  );
}
