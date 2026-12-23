"use client";

// 7) "Son yüklemeler": son 5 satır; "Tümünü göster" geri kalanı açar. (Eski StatusBadge burada.)

import { useState } from "react";
import { formatRunDate } from "@/lib/auto-upload-view";
import { Inbox } from "./icons";
import type { UploadLog } from "./types";
import { C } from "./styles";
import { Inner, Panel } from "../depot/ui";

const PREVIEW_COUNT = 5;

export function RecentUploads({ logs, total }: { logs: UploadLog[]; total: number }) {
  const [all, setAll] = useState(false);
  const rows = all ? logs : logs.slice(0, PREVIEW_COUNT);

  return (
    <Panel title="Yükleme geçmişi" right={`${total} toplam`}>

      {logs.length === 0 ? (
        <div style={{ textAlign: "center", padding: "1.5rem 0", color: C.muted }}>
          <Inbox style={{ fontSize: "2rem", display: "block", margin: "0 auto 8px" }} />
          <div>Henüz yükleme yapılmamış</div>
        </div>
      ) : (
        <>
          <div style={{ display: "grid", gap: 8 }}>
            {rows.map((log) => <Inner key={log.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
              <span style={{ color: C.muted, fontSize: 12, whiteSpace: "nowrap" }}>{formatRunDate(log.ranAt)}</span>
              <div style={{ textAlign: "right" }}><div style={{ color: log.status === "success" ? C.success : log.status === "failed" ? C.danger : C.warning, fontSize: 13, fontWeight: 600 }}>{log.productsUploaded} yüklendi · {log.productsSkipped} atlandı</div>{log.errorMessage && <div style={{ color: C.muted, fontSize: 11, marginTop: 4, overflowWrap: "anywhere" }}>{log.errorMessage}</div>}</div>
            </Inner>)}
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
    </Panel>
  );
}
