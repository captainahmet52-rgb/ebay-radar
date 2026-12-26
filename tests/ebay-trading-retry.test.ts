import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchSellerUserInfo, sendMessageToPartner } from "@/lib/ebay/trading";

const fetchMock = vi.fn();
const send = () => sendMessageToPartner("EBAY_US", "tok", { itemId: "1", recipientId: "b", subject: "s", body: "x" });
const ok = () => new Response("<AddMemberMessageAAQToPartnerResponse><Ack>Success</Ack></AddMemberMessageAAQToPartnerResponse>");
const fail = (status: number) => () => Promise.resolve(new Response("", { status }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Trading API tekrar denemesi", () => {
  it("alıcı mesajı 503'te tekrarlanmaz", async () => {
    fetchMock.mockImplementation(fail(503));
    const done = expect(send()).rejects.toThrow("503");
    await vi.runAllTimersAsync();
    await done;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("alıcı mesajı 429'da tekrar denenir", async () => {
    fetchMock.mockImplementationOnce(fail(429)).mockResolvedValueOnce(ok());
    const done = send();
    await vi.runAllTimersAsync();
    await expect(done).resolves.toMatchObject({ ack: "Success" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("diğer çağrılar 503'te eskisi gibi dener", async () => {
    fetchMock.mockImplementation(fail(503));
    const done = expect(fetchSellerUserInfo("EBAY_US", "tok")).rejects.toThrow("503");
    await vi.runAllTimersAsync();
    await done;
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
