"use client";

import { useRef } from "react";
import { PLATFORMS } from "./platforms";
import { roveTarget } from "./roving";


interface Props {
  label: string;
  value: number;
  onPick: (i: number) => void;
  className?: string;
}

/** Platform seçici: tek seçimli radiogroup, ok tuşlarıyla gezinir. */
export function PlatformPills({ label, value, onPick, className = "plat" }: Props) {
  const btns = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div className={className}>
      <div className="pills" role="radiogroup" aria-label={label}>
        {PLATFORMS.map((p, i) => (
          <button
            key={p.key}
            ref={(el) => {
              btns.current[i] = el;
            }}
            type="button"
            className="pill"
            role="radio"
            aria-checked={value === i}
            tabIndex={value === i ? 0 : -1}
            data-c={p.c}
            onClick={() => onPick(i)}
            onKeyDown={(e) => {
              const t = roveTarget(e.key, i, PLATFORMS.length);
              if (t === null) return;
              e.preventDefault();
              onPick(t);
              btns.current[t]?.focus();
            }}
          >
            <i />
            {p.name}
            {p.soon && <small className="soon">Hazırlanıyor</small>}
          </button>
        ))}
      </div>
    </div>
  );
}
