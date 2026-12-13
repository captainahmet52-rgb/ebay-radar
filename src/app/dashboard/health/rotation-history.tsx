"use client";

import { useState } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import type { RotationHistoryRow } from "./types";
import { formatDate } from "./types";

interface HistoryResponse {
  data: RotationHistoryRow[];
  meta: { page: number; totalPages: number; total: number };
}

export function RotationHistory({ accountId }: { accountId: string }) {
  const [page, setPage] = useState(1);
  const { data, isLoading } = useSWR<HistoryResponse>(`/api/health/${accountId}/history?page=${page}&limit=10`, fetcher);
  const rows = data?.data ?? [];
  const meta = data?.meta;

  if (isLoading) return <div className="shimmer h-24 rounded-xl" />;
  if (rows.length === 0) return <p className="text-sm text-slate-500">Henüz rotasyonla kapatılan ilan yok.</p>;

  return (
    <div>
      <ul className="divide-y divide-slate-700/40">
        {rows.map((r) => (
          <li key={r.id} className="py-2.5 flex flex-wrap items-baseline justify-between gap-2">
            <div className="min-w-0">
              <p className="font-mono text-xs text-violet-400 break-all">{r.asin ?? "—"}</p>
              <p className="text-xs text-slate-300 truncate max-w-full sm:max-w-[480px]">{r.title ?? r.detail ?? ""}</p>
            </div>
            <span className="text-[11px] text-slate-500 whitespace-nowrap">{formatDate(r.at)}</span>
          </li>
        ))}
      </ul>
      {meta && meta.totalPages > 1 && (
        <div className="flex items-center justify-between mt-3 text-xs text-slate-400">
          <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 rounded-lg bg-slate-800 disabled:opacity-40">
            Önceki
          </button>
          <span>
            {meta.page} / {meta.totalPages} ({meta.total} kayıt)
          </span>
          <button
            disabled={page >= meta.totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="px-3 py-1 rounded-lg bg-slate-800 disabled:opacity-40"
          >
            Sonraki
          </button>
        </div>
      )}
    </div>
  );
}
