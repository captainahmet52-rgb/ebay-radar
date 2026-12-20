import { afterEach, describe, expect, it, vi } from "vitest";
import { EbayClient } from "@/lib/ebay/client";

const ok = () => new Response(JSON.stringify({}), { status: 200 });

function stubFetch(...responses: Response[]) {
  const fetchMock = vi.fn();
  for (const r of responses) fetchMock.mockResolvedValueOnce(r);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const sentHeaders = (fetchMock: ReturnType<typeof vi.fn>, call: number) =>
  (fetchMock.mock.calls[call][1] as RequestInit).headers as Record<string, string>;

describe("EbayClient dil başlıkları", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("varsayılan olarak her iki başlığa da en-US yazar", async () => {
    const fetchMock = stubFetch(ok());
    await new EbayClient("tok", false).put("/sell/inventory/v1/inventory_item/X", {});
    const h = sentHeaders(fetchMock, 0);
    expect(h["Accept-Language"]).toBe("en-US");
    expect(h["Content-Language"]).toBe("en-US");
  });

  it("verilen locale'i her iki başlığa da yazar", async () => {
    const fetchMock = stubFetch(ok());
    await new EbayClient("tok", false, undefined, "en-GB").get("/x");
    const h = sentHeaders(fetchMock, 0);
    expect(h["Accept-Language"]).toBe("en-GB");
    expect(h["Content-Language"]).toBe("en-GB");
  });

  it("401 sonrası token yenileme retry'ında da başlıklar korunur", async () => {
    const fetchMock = stubFetch(new Response("{}", { status: 401 }), ok());
    const onRefresh = vi.fn().mockResolvedValue("tok2");
    await new EbayClient("tok", false, onRefresh, "de-DE").get("/x");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const call of [0, 1]) {
      const h = sentHeaders(fetchMock, call);
      expect(h["Accept-Language"]).toBe("de-DE");
      expect(h["Content-Language"]).toBe("de-DE");
    }
  });
});
