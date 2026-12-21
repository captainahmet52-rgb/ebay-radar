"use client";

// 7) "Son yüklemeler": son 5 satır; "Tümünü göster" geri kalanı açar. (Eski StatusBadge burada.)

import { useState } from "react";
import { formatRunDate } from "@/lib/auto-upload-view";
import { CheckCircle, Hourglass, Inbox, XCircle } from "./icons";
import type { UploadLog } from "./types";
import { C, SectionTitle, cardStyle } from "./styles";

const PREVIEW_COUNT = 5;

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { bg: string; color: string; label: string; icon: React.ReactNode }> = {
    success: { bg: "var(--tag-50, rgba(61,220,132,0.15))", color: "var(--tag-700, #3ddc84)", label: "Başarılı", icon: <CheckCircle /> },
    partial: { bg: "var(--cap-50, rgba(240,165,0,0.15))", color: "var(--cap-700, #f0a500)", label: "Kısmi", icon: <Hourglass /> },
    failed: { bg: "var(--rose-50, rgba(255,107,107,0.15))", color: "var(--rose-700, #ff6b6b)", label: "Hata", icon: <XCircle /> },
  };
  const s = map[status] ?? map.partial;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 10px", borderRadius: 20, background: s.bg, color: s.color, fontSize: "0.75rem", fontWeight: 600 }}>
      {s.icon} {s.label}
    </span>
  );
}

const th: React.CSSProperties = { textAlign: "left", padding: "8px 10px", borderBottom: `1px solid ${C.border}`, fontWeight: 600 };
const num: React.CSSProperties = { padding: "10px", textAlign: "center" };

export function RecentUploads({ logs, total }: { logs: UploadLog[]; total: number }) {
  const [all, setAll] = useState(false);
  const rows = all ? logs : logs.slice(0, PREVIEW_COUNT);

  return (
    <section style={{ ...cardStyle, marginBottom: 0 }} aria-labelledby="recent-title">
      <div id="recent-title"><SectionTitle text={`Son yüklemeler (${total})`} /></div>

      {logs.length === 0 ? (
        <div style={{ textAlign: "center", padding: "1.5rem 0", color: C.muted }}>
          <Inbox style={{ fontSize: "2rem", display: "block", margin: "0 auto 8px" }} />
          <div>Henüz yükleme yapılmamış</div>
        </div>
      ) : (
        <>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
              <thead>
                <tr style={{ color: C.muted, fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                  <th style={th}>Tarih</th>
                  <th style={th}>Durum</th>
                  <th style={{ ...th, textAlign: "center" }}>Yüklenen</th>
                  <th style={{ ...th, textAlign: "center" }}>Atlanan</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((log) => (
                  <tr key={log.id} style={{ borderBottom: "1px solid var(--line, rgba(255,255,255,0.04))" }}>
                    <td style={{ padding: "10px", color: C.muted, whiteSpace: "nowrap" }}>{formatRunDate(log.ranAt)}</td>
                    <td style={{ padding: "10px" }}>
                      <StatusBadge status={log.status} />
                      {log.errorMessage && (
                        <div style={{ fontSize: "0.72rem", color: C.muted, marginTop: 3, maxWidth: 260, lineHeight: 1.3, overflowWrap: "anywhere" }}>
                          {log.errorMessage}
                        </div>
                      )}
                    </td>
                    <td style={{ ...num, color: C.success, fontWeight: 600 }}>{log.productsUploaded}</td>
                    <td style={{ ...num, color: C.muted }}>{log.productsSkipped}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {logs.length > PREVIEW_COUNT && (
            <button
              type="button"
              aria-expanded={all}
              onClick={() => setAll((v) => !v)}
              style={{ marginTop: 8, background: "none", border: "none", color: C.accent2, cursor: "pointer", fontSize: "0.82rem", textDecoration: "underline" }}
            >
              {all ? "Daha az göster" : "Tümünü göster"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
