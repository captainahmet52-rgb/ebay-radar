"use client";

import { useRef, useState } from "react";
import { button } from "./match-send";

const BATCH = 60;
const SECONDS_EACH = 45;
const FAILED = "Yorumlar istenemedi.";

export function ReviewButton({ url, ids, onQueued }: { url: string; ids: string[]; onQueued: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const lock = useRef(false);

  const request = async () => {
    if (lock.current || !ids.length) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch(`${url}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productIds: ids.slice(0, BATCH) }),
      });
      const payload = await response.json().catch(() => ({})) as { data?: { queued: number }; error?: string };
      if (response.ok && payload.data) {
        const { queued } = payload.data;
        const first = ids.length > BATCH ? `İlk ${BATCH} ürün sıraya alındı. ` : "";
        setMessage(`${first}${queued} ürünün yorumu sırada, yaklaşık ${Math.ceil((queued * SECONDS_EACH) / 60)} dakika sürer`);
        onQueued();
      } else {
        setError(payload.error || FAILED);
      }
    } catch {
      setError(FAILED);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1">
      <button type="button" disabled={busy || !ids.length} onClick={() => void request()} className={button}>Yorumları getir ({ids.length})</button>
      {message && <p role="status" className="text-xs text-stone-400">{message}</p>}
      {error && <p role="alert" className="text-xs text-red-200">{error}</p>}
    </div>
  );
}
