"use client";

import { useState } from "react";
import useSWR from "swr";

interface Ping {
  clientId: string;
  version: string | null;
  seenAt: string;
  lastOrdersAt: string | null;
  lastOrdersCount: number | null;
  lastError: string | null;
  lastShape: unknown;
}

const fetcher = (url: string) => fetch(url).then((r) => r.json()) as Promise<{ items: Ping[] }>;
const ONLINE_MS = 30 * 60 * 1000;

function when(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" }) : "—";
}

/** Eklentilerin son sinyali + Etsy veri yapısı (sipariş okuyucuyu gerçek veriye göre ayarlamak için). */
export function ExtensionPingsSection() {
  const { data } = useSWR("/api/admin/etsy/extensions", fetcher);
  const [open, setOpen] = useState<string | null>(null);
  const items = data?.items ?? [];

  return (
    <section className="mb-8 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="font-semibold mb-1">Eklenti sinyalleri</h2>
      <p className="text-xs text-slate-400 mb-3">
        &quot;0 sipariş&quot; görünüp Etsy&apos;de sipariş varsa okuyucu ayarlanmalı: &quot;Yapı&quot;yı aç ve geliştiriciye ilet (müşteri bilgisi içermez).
      </p>
      <div className="overflow-x-auto">
      <table className="text-xs w-full min-w-[40rem]">
        <tbody>
          {items.map((p) => (
            <tr key={p.clientId} className="border-t border-slate-800 align-top">
              <td className="py-2 pr-3 font-mono">{p.clientId}</td>
              <td className={`py-2 pr-3 ${Date.now() - new Date(p.seenAt).getTime() < ONLINE_MS ? "text-green-400" : "text-red-400"}`}>
                {when(p.seenAt)}
              </td>
              <td className="py-2 pr-3 text-slate-400">v{p.version ?? "?"}</td>
              <td className="py-2 pr-3">{p.lastOrdersCount ?? "—"} sipariş · {when(p.lastOrdersAt)}</td>
              <td className="py-2 pr-3 text-amber-400 max-w-[220px]">{p.lastError}</td>
              <td className="py-2 text-right">
                {p.lastShape != null && (
                  <button onClick={() => setOpen(open === p.clientId ? null : p.clientId)} className="text-sky-300 hover:text-white">
                    Yapı
                  </button>
                )}
              </td>
            </tr>
          ))}
          {data && items.length === 0 && (
            <tr><td className="py-2 text-slate-500">Henüz hiçbir eklenti sinyal göndermedi.</td></tr>
          )}
        </tbody>
      </table>
      </div>
      {open && (
        <pre className="mt-3 max-h-96 overflow-auto rounded bg-slate-950 p-3 text-[11px] text-slate-300">
          {JSON.stringify(items.find((p) => p.clientId === open)?.lastShape, null, 2)}
        </pre>
      )}
    </section>
  );
}
