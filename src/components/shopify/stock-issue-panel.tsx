"use client";

// Stoksuz sipariş paneli — satıcının kararı (iletişim / çözüldü / iade) + geri sayım.
// Kural (sahibin kararı): 48 saat içinde karar yoksa sistem iptal edip iade eder.

import { useState } from "react";
import { AlertTriangle, Check, Copy, Loader2, RotateCcw } from "lucide-react";

export interface StockIssueOrder {
  id: string;
  name: string;
  stockIssueStatus: string | null;
  stockIssueDeadline: string | null;
  stockIssueError: string | null;
}

const RED = "#ef4444";
const GREEN = "#22c55e";
const GRAY = "#94a3b8";

// Müşteriler ABD'de — mesaj İngilizce. Müşteri e-postası sistemde tutulmadığı
// için satıcı bunu Shopify panelinden kendi gönderir.
function customerMessage(orderName: string): string {
  return (
    `Hi! Thank you for your order ${orderName}. Unfortunately, the item you ordered is ` +
    `temporarily out of stock at our supplier. We'd be happy to send you a similar item ` +
    `instead, or give you a full refund — just reply and let us know which you prefer. ` +
    `Sorry for the inconvenience!`
  );
}

function timeLeft(deadline: string | null): string {
  if (!deadline) return "kısa süre";
  const ms = new Date(deadline).getTime() - Date.now();
  if (ms <= 0) return "birkaç dakika";
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 24) return `${Math.floor(hours / 24)} gün ${hours % 24} saat`;
  return `${hours} saat ${Math.floor((ms % 3_600_000) / 60_000)} dakika`;
}

const CLOSED_TEXT: Record<string, { text: string; color: string }> = {
  resolved: { text: "Stok sorunu çözüldü olarak işaretlendi", color: GRAY },
  restocked: { text: "Stok geri geldi — siparişi gönderebilirsin", color: GREEN },
  refunding: { text: "İade işleniyor…", color: GRAY },
  refunded: { text: "Sipariş iptal edildi, müşteriye iade yapıldı", color: GRAY },
  auto_refunded: { text: "Süre dolduğu için sipariş otomatik iptal edildi, müşteriye iade yapıldı", color: GRAY },
};

export function StockIssuePanel({ order, onChanged }: { order: StockIssueOrder; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRefund, setConfirmRefund] = useState(false);
  const [copied, setCopied] = useState(false);

  const status = order.stockIssueStatus;
  if (!status) return null;

  const closed = CLOSED_TEXT[status];
  if (closed) {
    return (
      <p className="mt-3 text-xs rounded-xl px-3 py-2" style={{ color: closed.color, background: `${closed.color}12` }}>
        {closed.text}
      </p>
    );
  }

  async function act(action: "contacted" | "resolved" | "refund") {
    setBusy(action);
    setError(null);
    try {
      const res = await fetch(`/api/shopify/orders/${order.id}/stock-issue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "İşlem yapılamadı");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "İşlem yapılamadı");
    } finally {
      setBusy(null);
      setConfirmRefund(false);
    }
  }

  async function copyAndMarkContacted() {
    try {
      await navigator.clipboard.writeText(customerMessage(order.name));
      setCopied(true);
    } catch {
      setError("Mesaj kopyalanamadı — elle yazabilirsin");
    }
    if (status === "open") await act("contacted");
  }

  const failed = status === "refund_failed";
  const manual = status === "manual_required";
  const canContact = status === "open" || status === "contacted";

  return (
    <div className="mt-3 rounded-xl p-3" style={{ background: `${RED}10`, border: `1px solid ${RED}40` }}>
      <p className="text-xs font-bold flex items-center gap-1.5" style={{ color: RED }}>
        <AlertTriangle className="h-3.5 w-3.5" />
        {failed ? "İade yapılamadı" : manual ? "Elle karar gerekiyor" : "Tedarikçide stok yok"}
      </p>
      <p className="text-xs text-slate-300 mt-1 leading-relaxed">
        {failed
          ? `Shopify iadeyi kabul etmedi${order.stockIssueError ? ` (${order.stockIssueError})` : ""}. Tekrar dene ya da Shopify panelinden elle iade et.`
          : manual
            ? "Bu siparişte bir ürün stoksuz ama diğerleri gönderilebilir. Satılabilir ürünleri kaybetmemek için sistem otomatik iade yapmadı — Shopify panelinden yalnız stoksuz ürünü iade et, sonra “Çözüldü” de."
            : `Müşteriye benzer ürün ya da iade teklif et. ${timeLeft(order.stockIssueDeadline)} içinde karar vermezsen sipariş otomatik iptal edilip müşteriye iade edilir.`}
      </p>

      <div className="mt-2.5 flex flex-wrap gap-2">
        {canContact && (
          <ActionButton onClick={copyAndMarkContacted} busy={busy === "contacted"} disabled={busy !== null}>
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {status === "open" ? "Müşteri mesajını kopyala (+72 saat)" : "Mesajı tekrar kopyala"}
          </ActionButton>
        )}
        {!failed && (
          <ActionButton onClick={() => act("resolved")} busy={busy === "resolved"} disabled={busy !== null}>
            <Check className="h-3 w-3" /> Çözüldü
          </ActionButton>
        )}
        {confirmRefund ? (
          <ActionButton onClick={() => act("refund")} busy={busy === "refund"} disabled={busy !== null} danger>
            {manual ? "Evet, TÜM siparişi iptal et ve iade et (geri alınamaz)" : "Evet, iptal et ve iade et (geri alınamaz)"}
          </ActionButton>
        ) : (
          <ActionButton onClick={() => setConfirmRefund(true)} busy={false} disabled={busy !== null} danger>
            <RotateCcw className="h-3 w-3" /> {failed ? "İadeyi tekrar dene" : "Şimdi iade et"}
          </ActionButton>
        )}
      </div>

      {copied && status !== "open" && (
        <p className="text-[11px] text-slate-400 mt-2">Mesaj kopyalandı — Shopify panelinde siparişten müşteriye gönder.</p>
      )}
      {error && <p className="text-[11px] mt-2" style={{ color: RED }}>{error}</p>}
    </div>
  );
}

function ActionButton({
  onClick,
  busy,
  disabled,
  danger,
  children,
}: {
  onClick: () => void;
  busy: boolean;
  disabled: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  const color = danger ? RED : "#e2e8f0";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1.5 text-[11px] font-bold rounded-lg px-2.5 py-2 sm:py-1.5 transition-opacity hover:opacity-80 disabled:opacity-50"
      style={{ color, border: `1px solid ${color}40`, background: `${color}10` }}
    >
      {busy && <Loader2 className="h-3 w-3 animate-spin" />}
      {children}
    </button>
  );
}
