"use client";

// "İlan ayarları": yasaklı markalar (/api/blocked-brands) + başlık/açıklama anahtarları (hemen kaydedilir).

import { useState } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import type { ActionResult } from "./use-settings";
import type { Settings } from "./types";
import { C, Hint, SaveNote, cardStyle, inputStyle, primaryBtnStyle } from "./styles";
import { Label } from "../depot/ui";

type Toggle = "ebayStripBrand" | "ebayPhotosInDescription";
type Note = { text: string; ok: boolean } | null;

const TOGGLES: { key: Toggle; label: string; hint: string }[] = [
  { key: "ebayStripBrand", label: "Markayı başlıktan ve açıklamadan çıkar",
    hint: "Marka, ürün özelliklerinde yine doğru yazılır. Marka adıyla arayan alıcılar ürünü bulamayabilir." },
  { key: "ebayPhotosInDescription", label: "Açıklamaya ürün fotoğrafı ekle",
    hint: "En fazla 5 fotoğraf eklenir." },
];

interface Props {
  saved: Settings;
  loaded: boolean;
  onToggle: (patch: Partial<Settings>) => Promise<ActionResult>;
}

export function ListingQualityCard({ saved, loaded, onToggle }: Props) {
  const { data, error, mutate } = useSWR<{ data: { id: string; name: string }[] }>("/api/blocked-brands", fetcher);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [brandNote, setBrandNote] = useState<Note>(null);
  const [toggling, setToggling] = useState(false);
  const [toggleNote, setToggleNote] = useState<Note>(null);
  const brands = data?.data;

  async function change(url: string, init: RequestInit, done: string): Promise<boolean> {
    setBusy(true);
    setBrandNote(null);
    try {
      const res = await fetch(url, init);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBrandNote({ text: body.error ?? "İşlem başarısız — tekrar dene", ok: false });
        return false;
      }
      await mutate();
      setBrandNote({ text: done, ok: true });
      return true;
    } catch {
      setBrandNote({ text: "Bağlantı hatası — tekrar dene", ok: false });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !name.trim()) return;
    const ok = await change("/api/blocked-brands", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }, "Eklendi ✓");
    if (ok) setName("");
  }

  async function toggle(key: Toggle, value: boolean) {
    setToggling(true);
    setToggleNote(null);
    const r = await onToggle({ [key]: value });
    setToggleNote({ text: r.message, ok: r.ok });
    setToggling(false);
  }

  return (
    <section style={cardStyle} aria-labelledby="listing-quality-title">
      <div id="listing-quality-title"><Label>İLAN AYARLARI</Label></div>
      <form onSubmit={add}>
        <label htmlFor="blocked-brand" style={{ display: "block", color: C.text, marginBottom: 4 }}>Yasaklı markalarım</label>
        <div style={{ display: "flex", gap: 8 }}>
          <input id="blocked-brand" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} style={{ ...inputStyle, flex: 1 }} />
          <button type="submit" disabled={busy || !name.trim()} style={{ ...primaryBtnStyle, opacity: busy || !name.trim() ? 0.5 : 1 }}>Ekle</button>
        </div>
      </form>
      {error ? <p role="alert" style={{ color: C.danger, margin: "8px 0 0" }}>Markalar yüklenemedi. Sayfayı yenile.</p>
        : !brands ? <Hint>Yükleniyor…</Hint>
        : brands.length === 0 ? <Hint>Henüz marka eklemedin.</Hint>
        : <ul style={{ display: "flex", flexWrap: "wrap", gap: 6, listStyle: "none", padding: 0, margin: "8px 0 0" }}>
            {brands.map((b) => (
              <li key={b.id} style={{ display: "flex", alignItems: "center", gap: 6, maxWidth: "100%", border: `1px solid ${C.border}`, borderRadius: 999, padding: "3px 6px 3px 10px", fontSize: 12, color: C.text, background: C.bg }}>
                <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{b.name}</span>
                <button type="button" aria-label={`${b.name} markasını kaldır`} disabled={busy}
                  onClick={() => void change(`/api/blocked-brands/${b.id}`, { method: "DELETE" }, "Kaldırıldı ✓")}
                  style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", padding: "0 6px", fontSize: 16 }}>×</button>
              </li>
            ))}
          </ul>}
      <SaveNote note={brandNote} />
      <Hint>Bu markaların yeni ürünleri yüklenmez. Yayındaki ilanlar kendiliğinden kapanmaz.</Hint>

      {TOGGLES.map((t) => (
        <div key={t.key} style={{ marginTop: 14 }}>
          <label style={{ display: "flex", gap: 8, alignItems: "center", color: C.text }}>
            <input type="checkbox" checked={saved[t.key]} disabled={!loaded || toggling} aria-describedby={`${t.key}-hint`}
              onChange={(e) => void toggle(t.key, e.target.checked)} />
            {t.label}
          </label>
          <div id={`${t.key}-hint`}><Hint>{t.hint}</Hint></div>
        </div>
      ))}
      <SaveNote note={toggleNote} />
      <Hint>Bu iki ayar yeni ilanlara ve İlan Doktoru’nun yenilediği ilanlara uygulanır.</Hint>
    </section>
  );
}
