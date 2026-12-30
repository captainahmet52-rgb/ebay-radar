import { afterEach, describe, expect, it, vi } from "vitest";

import { AquilineError, assignTracking, ensureProfile, isAquilinePageDue, uploadTrackingHtml } from "@/lib/aquiline";

const fetchMock = vi.fn();

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function setup() {
  vi.stubEnv("AQUILINE_API_TOKEN", "test-id.test-gizli");
  vi.stubGlobal("fetch", fetchMock);
}

function reply(status: number, body: unknown, json = true) {
  return { ok: status >= 200 && status < 300, status, json: json ? async () => body : async () => { throw new Error("html"); } };
}

describe("Aquiline istemcisi", () => {
  it("Bearer başlığını ve tam URL'yi gönderir", async () => {
    setup();
    fetchMock.mockResolvedValue(reply(200, { success: true }));
    await ensureProfile({ profileId: "lean-u1", label: "Lean", storeAddress: { city: "NY" } });
    expect(fetchMock).toHaveBeenCalledWith("https://aquiline-tracking.com/app/api/integration/v1/profiles/lean-u1", expect.objectContaining({ headers: { Authorization: "Bearer test-id.test-gizli" } }));
  });

  it("404 profili POST ile oluşturur, 200 ise oluşturmaz", async () => {
    setup();
    fetchMock.mockResolvedValueOnce(reply(404, { success: false })).mockResolvedValueOnce(reply(200, { success: true }));
    await ensureProfile({ profileId: "lean-u1", label: "Lean", storeAddress: { city: "NY" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: "POST" });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(reply(200, { success: true }));
    await ensureProfile({ profileId: "lean-u1", label: "Lean", storeAddress: {} });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("401 ve API hata yanıtını token içermeyen AquilineError yapar", async () => {
    setup();
    fetchMock.mockResolvedValue(reply(401, { success: false, code: "auth", message: "reddedildi" }));
    await expect(ensureProfile({ profileId: "x", label: "x", storeAddress: {} })).rejects.toBeInstanceOf(AquilineError);
    fetchMock.mockResolvedValue(reply(400, { success: false, code: "bad", message: "token test-id.test-gizli reddedildi" }));
    const err = await ensureProfile({ profileId: "x", label: "x", storeAddress: {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AquilineError);
    expect((err as Error).message).not.toContain("test-id.test-gizli");
  });

  it("yalnız geçerli AQ numarasını kabul eder", async () => {
    setup();
    fetchMock.mockResolvedValue(reply(200, { aquiline: "AQAA0849240326YQ" }));
    await expect(assignTracking("p", "o", { trackingUrl: "u", retailer: "amazon-us", marketplaceHost: "www.amazon.com", sourceTracking: "Amazon", shippingAddress: { city: "x", state: "x", zip_code: "x", country: "US" } })).resolves.toBe("AQAA0849240326YQ");
    fetchMock.mockResolvedValueOnce(reply(200, { aquiline: "TBA123" })).mockResolvedValueOnce(reply(200, {}));
    const input = { trackingUrl: "u", retailer: "amazon-us" as const, marketplaceHost: "www.amazon.com" as const, sourceTracking: "Amazon" as const, shippingAddress: { city: "x", state: "x", zip_code: "x", country: "US" } };
    await expect(assignTracking("p", "o", input)).rejects.toMatchObject({ code: "invalid_number" });
    await expect(assignTracking("p", "o", input)).rejects.toBeInstanceOf(AquilineError);
  });

  it("HTML yükleme yanıtını okur", async () => {
    setup();
    fetchMock.mockResolvedValue(reply(200, { outcome: "ok", trackingUpdateStatus: "updated" }));
    await expect(uploadTrackingHtml("p", "o", { trackingUrl: "u", html: "<html>" })).resolves.toMatchObject({ outcome: "ok", trackingUpdateStatus: "updated" });
  });
});

describe("Aquiline takip sayfası zamanı", () => {
  const now = new Date("2026-12-30T12:00:00Z");
  const at = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
  const check = (uploaded: Date | null, delivered: Date | null = null, fulfillment: string | null = "f1") => isAquilinePageDue({ ebayFulfillmentId: fulfillment, aquilineUploadedAt: uploaded, deliveredAt: delivered }, now);

  it("yüklenmemişte true, 2 saatte false, 11 saatte true", () => {
    expect(check(null)).toBe(true);
    expect(check(at(2))).toBe(false);
    expect(check(at(11))).toBe(true);
  });
  it("teslimden önce tekrar ister, teslimden sonra istemez", () => {
    expect(check(at(1), at(0))).toBe(true);
    expect(check(at(-1), at(0))).toBe(false);
  });
  it("eBay fulfillment yoksa true", () => expect(check(at(1), null, null)).toBe(true));
});
