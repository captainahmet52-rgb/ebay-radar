import { describe, expect, it } from "vitest";
import { keepOldest, planRotationCount, rotationFloor, sortOldestFirst } from "@/lib/listing-health/rotation";

describe("rotationFloor", () => {
  it("limit biliniyorsa yarısı, bilinmiyorsa 100", () => {
    expect(rotationFloor(1000)).toBe(500);
    expect(rotationFloor(301)).toBe(151);
    expect(rotationFloor(null)).toBe(100);
    expect(rotationFloor(0)).toBe(100);
  });
});

describe("planRotationCount", () => {
  it("rotasyon kapalıysa 0", () => {
    expect(planRotationCount({ rotationPerDay: 0, activeCount: 900, sellingLimitQty: 1000, candidateCount: 50 })).toBe(0);
  });
  it("günlük hedef, aday sayısı ve taban fazlasının en küçüğü", () => {
    expect(planRotationCount({ rotationPerDay: 5, activeCount: 900, sellingLimitQty: 1000, candidateCount: 50 })).toBe(5);
    expect(planRotationCount({ rotationPerDay: 5, activeCount: 900, sellingLimitQty: 1000, candidateCount: 2 })).toBe(2);
    expect(planRotationCount({ rotationPerDay: 10, activeCount: 503, sellingLimitQty: 1000, candidateCount: 50 })).toBe(3);
  });
  it("taban altına asla inmez", () => {
    expect(planRotationCount({ rotationPerDay: 10, activeCount: 500, sellingLimitQty: 1000, candidateCount: 50 })).toBe(0);
    expect(planRotationCount({ rotationPerDay: 10, activeCount: 80, sellingLimitQty: null, candidateCount: 50 })).toBe(0);
    expect(planRotationCount({ rotationPerDay: 10, activeCount: 105, sellingLimitQty: null, candidateCount: 50 })).toBe(5);
  });
});

describe("aday sıralama", () => {
  const mk = (id: string, day: number) => ({ id, createdAt: new Date(2026, 0, day) });
  it("en eski önce, girdiyi değiştirmez", () => {
    const input = [mk("b", 5), mk("a", 1), mk("c", 3)];
    const out = sortOldestFirst(input);
    expect(out.map((x) => x.id)).toEqual(["a", "c", "b"]);
    expect(input.map((x) => x.id)).toEqual(["b", "a", "c"]);
  });
  it("keepOldest en eski K tanesini tutar", () => {
    const kept = keepOldest([mk("a", 1), mk("d", 9)], [mk("b", 2), mk("c", 3)], 3);
    expect(kept.map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
});
