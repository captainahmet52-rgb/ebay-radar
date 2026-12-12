import type { AgentLiveness } from "@/lib/kaptan/agent-status";

export interface ServerAgentChip {
  id: string;
  name: string;
  role: string;
  market: string;
  liveness: AgentLiveness;
}

export interface ServerRow {
  id: string;
  name: string;
  ip: string | null;
  provider: string | null;
  monthlyUsd: number | null;
  note: string | null;
  status: string;
  openAgents: number;
  totalAgents: number;
  agents: ServerAgentChip[];
}

export interface ServersData {
  servers: ServerRow[];
  activeCount: number;
  monthlyTotalUsd: number;
}

export const FIELD = "rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm focus:border-cyan-500 outline-none";
export const PASSWORD_HINT = "Şifre yazma — erişim bilgisi panele konmaz.";
