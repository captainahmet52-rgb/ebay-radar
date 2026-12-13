"use client";

import { useState } from "react";
import useSWR from "swr";
import { ETSY_CATALOG } from "@/lib/etsy-catalog";

interface Supplier {
  id: string;
  email: string;
  supplierCategory: string | null;
  openOrders: number;
}

interface AdminOrder {
  id: string;
  productTitle: string;
  category: string;
  typeName: string;
  status: string;
  shippingUsd: number;
  shippingChargedUsd: number | null;
  costUsd: number | null;
  chargedUsd: number | null;
  trackingNumber: string | null;
  error: string | null;
  createdAt: string;
  supplierUserId: string | null;
  seller: { email: string };
  supplier: { email: string } | null;
}

const STATUS_TR: Record<string, string> = {
  label_pending: "Etiket bekleniyor",
  label_ready: "Tedarikçi ödemesi bekliyor",
  sent: "Tedarikçide",
  in_production: "Üretimde",
  shipped: "Kargolandı",
  cancelled: "İptal",
};

const fetcher = <T,>(url: string) => fetch(url).then((r) => r.json()) as Promise<{ items: T[] }>;

async function send(url: string, method: string, body?: unknown): Promise<string | null> {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => null);
  if (res?.ok) return null;
  const data = (await res?.json().catch(() => ({}))) as { error?: string };
  return data?.error ?? "Olmadı";
}

export function SuppliersSection() {
  const { data, mutate } = useSWR("/api/admin/etsy/suppliers", fetcher<Supplier>);
  const [email, setEmail] = useState("");
  const [category, setCategory] = useState(ETSY_CATALOG[0].name);
  const [msg, setMsg] = useState("");

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const err = await send("/api/admin/etsy/suppliers", "POST", { email, category });
    setMsg(err ?? "Eklendi — tedarikçi çıkış yapıp tekrar girince paneli görür.");
    if (!err) setEmail("");
    void mutate();
  }

  async function remove(id: string) {
    const err = await send(`/api/admin/etsy/suppliers/${id}`, "DELETE");
    setMsg(err ?? "Kaldırıldı");
    void mutate();
  }

  return (
    <section className="mb-8 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="font-semibold mb-1">Tedarikçiler</h2>
      <p className="text-xs text-slate-400 mb-3">Kişi önce siteye üye olmalı. E-postasını ve ürettiği kategoriyi gir; siparişler o kategorinin en boş tedarikçisine gider.</p>
      <form onSubmit={(e) => void add(e)} className="flex flex-wrap gap-2 mb-3">
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tedarikci@ornek.com" type="email" required className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-sm" />
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-sm">
          {ETSY_CATALOG.map((c) => <option key={c.name}>{c.name}</option>)}
        </select>
        <button className="px-3 py-1 rounded bg-pink-600/80 hover:bg-pink-600 text-sm">Tedarikçi yap</button>
      </form>
      {msg && <p className="text-xs text-slate-300 mb-2">{msg}</p>}
      <div className="overflow-x-auto">
      <table className="text-sm w-full min-w-[28rem]">
        <tbody>
          {(data?.items ?? []).map((s) => (
            <tr key={s.id} className="border-t border-slate-800">
              <td className="py-1.5 break-all">{s.email}</td>
              <td className="py-1.5 text-slate-400">{s.supplierCategory ?? "—"}</td>
              <td className="py-1.5 text-slate-400">{s.openOrders} açık iş</td>
              <td className="py-1.5 text-right">
                <button onClick={() => void remove(s.id)} className="text-xs text-slate-400 hover:text-red-400">Kaldır</button>
              </td>
            </tr>
          ))}
          {data && data.items.length === 0 && (
            <tr><td className="py-2 text-xs text-slate-500">Henüz tedarikçi yok.</td></tr>
          )}
        </tbody>
      </table>
      </div>
    </section>
  );
}

export function OrdersSection() {
  const { data, mutate } = useSWR("/api/admin/etsy/orders", fetcher<AdminOrder>);
  const { data: sup } = useSWR("/api/admin/etsy/suppliers", fetcher<Supplier>);
  const [msg, setMsg] = useState("");

  async function act(id: string, body: Record<string, unknown>) {
    const err = await send(`/api/admin/etsy/orders/${id}`, "POST", body);
    setMsg(err ?? (body.action === "cancel" ? "İptal edildi, ücretler iade edildi" : "Aktarıldı"));
    void mutate();
  }

  return (
    <section className="mb-8 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="font-semibold mb-1">Tedarikçi siparişleri</h2>
      <p className="text-xs text-slate-400 mb-3">İptal: gönderi kargo sisteminde iptal edilmeye çalışılır, satıcıya kargo + tedarikçi ücreti iade edilir.</p>
      {msg && <p className="text-xs text-slate-300 mb-2">{msg}</p>}
      <div className="overflow-x-auto">
        <table className="text-xs w-full">
          <thead>
            <tr className="text-slate-400 text-left">
              <th className="pr-3 pb-1 font-normal">Ürün</th>
              <th className="pr-3 pb-1 font-normal">Satıcı</th>
              <th className="pr-3 pb-1 font-normal">Durum</th>
              <th className="pr-3 pb-1 font-normal">Kargo / Ürün</th>
              <th className="pr-3 pb-1 font-normal">Tedarikçi</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(data?.items ?? []).map((o) => {
              const open = ["sent", "in_production"].includes(o.status);
              const cancellable = !["shipped", "cancelled"].includes(o.status);
              return (
                <tr key={o.id} className="border-t border-slate-800 align-top">
                  <td className="py-2 pr-3 max-w-[220px]">
                    <div className="truncate">{o.productTitle}</div>
                    <div className="text-slate-500">{o.category} · {o.typeName}{o.trackingNumber && ` · ${o.trackingNumber}`}</div>
                    {o.error && <div className="text-amber-400">{o.error}</div>}
                  </td>
                  <td className="py-2 pr-3">{o.seller.email}</td>
                  <td className="py-2 pr-3">{STATUS_TR[o.status] ?? o.status}</td>
                  <td className="py-2 pr-3">${o.shippingUsd.toFixed(2)} / {o.costUsd !== null ? `$${o.costUsd.toFixed(2)}` : "—"}</td>
                  <td className="py-2 pr-3">
                    {open ? (
                      <select
                        value={o.supplierUserId ?? ""}
                        onChange={(e) => void act(o.id, { action: "reassign", supplierUserId: e.target.value })}
                        className="px-1 py-0.5 rounded bg-slate-900 border border-slate-700"
                      >
                        {(sup?.items ?? []).map((s) => <option key={s.id} value={s.id}>{s.email}</option>)}
                      </select>
                    ) : (
                      o.supplier?.email ?? "—"
                    )}
                  </td>
                  <td className="py-2 text-right">
                    {cancellable && (
                      <button onClick={() => void act(o.id, { action: "cancel" })} className="text-slate-400 hover:text-red-400">İptal + iade</button>
                    )}
                  </td>
                </tr>
              );
            })}
            {data && data.items.length === 0 && (
              <tr><td className="py-2 text-slate-500">Henüz sipariş yok.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
