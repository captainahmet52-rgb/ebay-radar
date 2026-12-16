"use client";

import { useState } from "react";
import useSWR from "swr";
import { ETSY_CATALOG } from "@/lib/etsy-catalog";
import { canForward, canShip } from "@/lib/etsy/supplier-core";
import { OrdersSection, SuppliersSection } from "./supplier-admin-sections";
import { ExtensionPingsSection } from "./extension-pings-section";
import { AutomationSection } from "./automation-section";

/**
 * Etsy admin — ürün türleri. Sistem siparişin hangi ürün olduğunu (3D içinde anahtarlık
 * mı saksı mı) ayırt edemez; satıcı siparişte türü seçer. Burada her türün tedarikçi
 * fiyatı (TL) ile kargo için ağırlık/ölçüsü girilir.
 */

interface ProductType {
  id: string;
  category: string;
  name: string;
  costTry: number | null;
  weightG: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  active: boolean;
}

type Draft = Omit<ProductType, "id"> & { id: string | null };

const fetcher = (url: string) => fetch(url).then((r) => r.json()) as Promise<{ items: ProductType[] }>;

const FIELDS = [
  { key: "costTry", label: "Fiyat (TL)", width: "w-24" },
  { key: "weightG", label: "Ağırlık (g)", width: "w-20" },
  { key: "lengthCm", label: "Uzun. (cm)", width: "w-16" },
  { key: "widthCm", label: "Gen. (cm)", width: "w-16" },
  { key: "heightCm", label: "Yük. (cm)", width: "w-16" },
] as const;

type FieldKey = (typeof FIELDS)[number]["key"];

function blank(category: string, name: string): Draft {
  return { id: null, category, name, costTry: null, weightG: null, lengthCm: null, widthCm: null, heightCm: null, active: true };
}

/** Kayıtlı türler + katalogda olup henüz girilmemiş alt kategoriler (boş satır). */
function rowsFor(category: string, saved: ProductType[], extra: string[]): Draft[] {
  const mine = saved.filter((t) => t.category === category);
  const names = new Set(mine.map((t) => t.name.toLowerCase()));
  const catalog = ETSY_CATALOG.find((c) => c.name === category)?.subCategories ?? [];
  const missing = [...catalog, ...extra].filter((n) => !names.has(n.toLowerCase()));
  return [...mine, ...[...new Set(missing)].map((n) => blank(category, n))];
}

function toNumber(raw: string, integer: boolean): number | null {
  const n = Number(raw.replace(",", "."));
  if (!raw.trim() || !Number.isFinite(n) || n <= 0) return null;
  return integer ? Math.round(n) : n;
}

function Row({ initial, onSaved }: { initial: Draft; onSaved: () => void }) {
  const [row, setRow] = useState(initial);
  const [text, setText] = useState<Record<FieldKey, string>>(() =>
    Object.fromEntries(FIELDS.map((f) => [f.key, initial[f.key]?.toString() ?? ""])) as Record<FieldKey, string>
  );
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const values = Object.fromEntries(
    FIELDS.map((f) => [f.key, toNumber(text[f.key], f.key === "weightG")])
  ) as Record<FieldKey, number | null>;

  async function save() {
    setBusy(true);
    setMsg("");
    const body = { ...values, active: row.active, ...(row.id ? {} : { category: row.category, name: row.name }) };
    const res = await fetch(row.id ? `/api/admin/etsy/product-types/${row.id}` : "/api/admin/etsy/product-types", {
      method: row.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const data = (await res?.json().catch(() => ({}))) as { item?: ProductType; error?: string };
    setBusy(false);
    if (!res?.ok || !data.item) {
      setMsg(data.error ?? "Kaydedilemedi");
      return;
    }
    setRow(data.item);
    setMsg("Kaydedildi");
    onSaved();
  }

  async function remove() {
    if (!row.id) return;
    setBusy(true);
    const res = await fetch(`/api/admin/etsy/product-types/${row.id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (res?.ok) onSaved();
    else setMsg("Silinemedi");
  }

  const missing = [!canForward(values) && "fiyat", !canShip(values) && "kargo ölçüsü"].filter(Boolean);

  return (
    <tr className="border-t border-slate-800">
      <td className="py-2 pr-3 text-sm">
        {row.name}
        {!row.id && <span className="ml-2 text-[10px] text-slate-500">(kaydedilmedi)</span>}
      </td>
      {FIELDS.map((f) => (
        <td key={f.key} className="py-2 pr-2">
          <input
            inputMode="decimal"
            value={text[f.key]}
            onChange={(e) => setText({ ...text, [f.key]: e.target.value })}
            className={`${f.width} px-2 py-1 rounded bg-slate-900 border border-slate-700 text-sm`}
          />
        </td>
      ))}
      <td className="py-2 pr-2">
        <input type="checkbox" checked={row.active} onChange={(e) => setRow({ ...row, active: e.target.checked })} />
      </td>
      <td className="py-2 text-xs whitespace-nowrap">
        <button onClick={() => void save()} disabled={busy} className="px-2 py-1 rounded bg-pink-600/80 hover:bg-pink-600 disabled:opacity-50">
          Kaydet
        </button>
        {row.id && (
          <button onClick={() => void remove()} disabled={busy} className="ml-2 px-2 py-1 rounded border border-slate-700 text-slate-400 hover:text-red-400">
            Sil
          </button>
        )}
        <span className={`ml-2 ${msg === "Kaydedildi" ? "text-green-400" : "text-red-400"}`}>{msg}</span>
        {!msg && missing.length > 0 && <span className="ml-2 text-amber-400">Eksik: {missing.join(", ")}</span>}
      </td>
    </tr>
  );
}

function CategoryBlock({ category, saved, onSaved }: { category: string; saved: ProductType[]; onSaved: () => void }) {
  const [extra, setExtra] = useState<string[]>([]);
  const [newName, setNewName] = useState("");
  const rows = rowsFor(category, saved, extra);

  return (
    <section className="mb-8 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="font-semibold mb-3">{category}</h2>
      <div className="overflow-x-auto">
        <table className="text-left">
          <thead>
            <tr className="text-xs text-slate-400">
              <th className="pr-3 pb-1 font-normal">Ürün türü</th>
              {FIELDS.map((f) => (
                <th key={f.key} className="pr-2 pb-1 font-normal">{f.label}</th>
              ))}
              <th className="pr-2 pb-1 font-normal">Açık</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Row key={r.id ?? `new-${r.name}`} initial={r} onSaved={onSaved} />
            ))}
          </tbody>
        </table>
      </div>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = newName.trim();
          if (n.length >= 2) setExtra([...extra, n]);
          setNewName("");
        }}
      >
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Yeni ürün türü (örn. Saksı)"
          maxLength={60}
          className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-sm"
        />
        <button className="px-3 py-1 rounded border border-slate-700 text-sm hover:bg-slate-800">Satır ekle</button>
      </form>
    </section>
  );
}

export default function AdminEtsyPage() {
  const { data, mutate, isLoading } = useSWR("/api/admin/etsy/product-types", fetcher);
  const saved = data?.items ?? [];

  return (
    <div className="max-w-5xl">
      <h1 className="text-xl font-bold mb-4">Etsy Yönetimi</h1>
      <AutomationSection />
      <OrdersSection />
      <SuppliersSection />
      <ExtensionPingsSection />
      <h2 className="text-lg font-bold mb-1">Ürün Türleri</h2>
      <p className="text-sm text-slate-400 mb-6">
        Satıcı siparişi tedarikçiye gönderirken ürün türünü buradan seçer. Fiyat tedarikçiye ödenen tutardır (TL),
        cüzdandan güncel kurla dolar olarak kesilir. Ağırlık ve ölçü kargo etiketi için gerekir. Fiyatı girilmemiş tür
        satıcıya gösterilmez.
      </p>
      {isLoading ? (
        <p className="text-sm text-slate-400">Yükleniyor…</p>
      ) : (
        ETSY_CATALOG.map((c) => <CategoryBlock key={c.name} category={c.name} saved={saved} onSaved={() => void mutate()} />)
      )}
    </div>
  );
}
