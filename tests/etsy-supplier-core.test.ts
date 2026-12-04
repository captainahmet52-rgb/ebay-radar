import { describe, expect, it } from "vitest";
import {
  canForward,
  canShip,
  canSupplierMove,
  checkUpload,
  costTryToUsd,
  pickSupplier,
  safeFileName,
  sniffFileMime,
} from "@/lib/etsy/supplier-core";
import { productTypeCreate, productTypeValues } from "@/lib/etsy/product-type-schema";

const pdf = (size: number) => {
  const b = new Uint8Array(size);
  b.set([0x25, 0x50, 0x44, 0x46]);
  return b;
};

describe("file checks", () => {
  it("trusts bytes, not names", () => {
    expect(sniffFileMime(pdf(10))).toBe("application/pdf");
    expect(sniffFileMime(new TextEncoder().encode("<html>"))).toBeNull();
  });

  it("accepts a PDF label but not a PDF design", () => {
    expect(checkUpload("label", pdf(500))).toEqual({ ok: true, mime: "application/pdf" });
    expect(checkUpload("design", pdf(500)).ok).toBe(false);
  });

  it("rejects empty and oversized files", () => {
    expect(checkUpload("label", pdf(50)).ok).toBe(false);
    expect(checkUpload("label", pdf(4 * 1024 * 1024)).ok).toBe(false);
  });

  it("makes safe download names", () => {
    expect(safeFileName("../../etc/pass wd.exe", "image/png")).toBe("etc-pass-wd.png");
    expect(safeFileName("...", "application/pdf")).toBe("dosya.pdf");
  });
});

describe("pickSupplier", () => {
  it("gives the order to the least busy supplier of the category", () => {
    const picked = pickSupplier(
      [
        { id: "a", supplierCategory: "3D", openOrders: 4 },
        { id: "b", supplierCategory: "3d ", openOrders: 1 },
        { id: "c", supplierCategory: "Crochet", openOrders: 0 },
      ],
      "3D"
    );
    expect(picked?.id).toBe("b");
  });

  it("returns null when nobody makes that category", () => {
    expect(pickSupplier([{ id: "c", supplierCategory: "Crochet", openOrders: 0 }], "3D")).toBeNull();
  });
});

describe("supplier status moves", () => {
  it("only allows forward steps", () => {
    expect(canSupplierMove("sent", "in_production")).toBe(true);
    expect(canSupplierMove("in_production", "shipped")).toBe(true);
    expect(canSupplierMove("shipped", "in_production")).toBe(false);
    expect(canSupplierMove("cancelled", "shipped")).toBe(false);
  });
});

describe("product types", () => {
  const full = { costTry: 80, weightG: 50, lengthCm: 10, widthCm: 8, heightCm: 3 };

  it("needs a price before it can go to a supplier", () => {
    expect(canForward(full)).toBe(true);
    expect(canForward({ costTry: null })).toBe(false);
  });

  it("needs weight and all three sizes before a label can be bought", () => {
    expect(canShip(full)).toBe(true);
    expect(canShip({ ...full, heightCm: null })).toBe(false);
  });

  it("converts TL to dollars with the current rate", () => {
    expect(costTryToUsd(80, 40)).toBe(2);
    expect(costTryToUsd(100, 0)).toBeNull();
    expect(costTryToUsd(null, 40)).toBeNull();
  });

  it("validates admin input", () => {
    const base = { ...full, active: true };
    expect(productTypeValues.safeParse(base).success).toBe(true);
    expect(productTypeValues.safeParse({ ...base, weightG: 12.5 }).success).toBe(false);
    expect(productTypeValues.safeParse({ ...base, costTry: -1 }).success).toBe(false);
    expect(productTypeCreate.safeParse({ ...base, category: "3D", name: "Anahtarlık" }).success).toBe(true);
    expect(productTypeCreate.safeParse({ ...base, category: "Uydurma", name: "Anahtarlık" }).success).toBe(false);
  });
});
