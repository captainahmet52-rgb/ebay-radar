// Eklentiler sayfası — paylaşılan tipler ve küçük yardımcılar.
import type { AgentLiveness } from "@/lib/kaptan/agent-status";
import type { AgentCapacity } from "@/lib/kaptan/capacity";

export type { AgentCapacity, AgentLiveness };

export interface AgentView {
  id: string;
  name: string;
  role: string;
  roleLabel: string;
  market: string;
  serverId: string | null;
  keyHint: string;
  status: string;
  version: string | null;
  lastSeenAt: string | null;
  lastError: string | null;
  throttled: boolean;
  today: number;
  total: number;
  liveness: AgentLiveness;
  livenessText: string;
  /** Kırmızı uyarı: doğrulamada takıldı / nabız var ama iş bitmiyor. */
  alert: "captcha" | "stuck" | null;
}

export interface ServerLite {
  id: string;
  name: string;
  ip: string | null;
  provider: string | null;
  note: string | null;
  status: string;
}

export interface AgentsData {
  agents: AgentView[];
  capacity: AgentCapacity[];
  servers: ServerLite[];
  queues: { kind: string; market: string; status: string; count: number }[];
}

export const ROLE_OPTIONS = [
  { key: "stock", label: "Stok kontrol (öncelikli)", short: "Stok kontrol" },
  { key: "product", label: "Ürün verisi", short: "Ürün verisi" },
  { key: "asin", label: "ASIN toplayıcı", short: "ASIN toplayıcı" },
] as const;

/** Yeni eklenti penceresindeki seçenekler. eBay, eRank ve Etsy eklentileri kapasite/uyarı hesabında YOK (ROLE_OPTIONS'a girmez). */
export const NEW_AGENT_ROLES = [...ROLE_OPTIONS, { key: "ebay_sales", label: "eBay satış okuyucu", short: "eBay satış okuyucu" }, { key: "erank", label: "eRank kelime", short: "eRank kelime" }, { key: "etsy_rank", label: "Etsy indirim takip", short: "Etsy indirim" }] as const;

export const FIELD = "rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm focus:border-cyan-500 outline-none";

export const DOT_CLASS: Record<AgentLiveness, string> = {
  working: "bg-emerald-400",
  late: "bg-amber-400",
  down: "bg-rose-500",
  resting: "bg-amber-400",
  captcha: "bg-rose-500",
  disabled: "bg-slate-500",
  never: "bg-slate-600",
};

export const TEXT_CLASS: Record<AgentLiveness, string> = {
  working: "text-emerald-300",
  late: "text-amber-300",
  down: "text-rose-300",
  resting: "text-amber-300",
  captcha: "text-rose-300",
  disabled: "text-slate-400",
  never: "text-slate-400",
};

export const fmt = (n: number) => n.toLocaleString("tr-TR");

export async function readJson<T = Record<string, unknown>>(r: Response): Promise<T & { error?: string }> {
  return (await r.json().catch(() => ({}))) as T & { error?: string };
}
