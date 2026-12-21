/** Ok tuşu → hedef indeks (radiogroup/tablist için dairesel gezinme). Home/End yalnız `ends` açıkken. */
export function roveTarget(key: string, i: number, n: number, ends = false): number | null {
  if (key === "ArrowRight" || key === "ArrowDown") return (i + 1) % n;
  if (key === "ArrowLeft" || key === "ArrowUp") return (i - 1 + n) % n;
  if (ends && key === "Home") return 0;
  if (ends && key === "End") return n - 1;
  return null;
}

/** CSS özel değişkeni (--w, --d …) taşıyan style nesnesi. */
export const cssVars = (o: Record<string, string | number>) => o as React.CSSProperties;
