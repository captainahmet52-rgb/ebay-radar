import { describe, expect, it } from "vitest";
import { readyConditions } from "@/lib/depot-stats";

describe("readyConditions teslimat filtresi", () => {
  it("varsayılanı kapalı tutar", () => {
    const sql = readyConditions({ market: "US" }).map((part) => part.sql).join(" ");
    expect(sql).not.toContain("deliveryDays");
  });
  it("sınırı parametre olarak uygular ve bilinmeyen süreyi dahil eder", () => {
    const condition = readyConditions({ market: "US", maxDeliveryDays: 8 }).find((part) => part.sql.includes("deliveryDays"));
    expect(condition?.sql).toContain('(d."deliveryDays" IS NULL OR d."deliveryDays" <=');
    expect(condition?.values).toContain(8);
  });
});
