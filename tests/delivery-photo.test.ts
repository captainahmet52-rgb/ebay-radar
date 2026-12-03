import { describe, expect, it } from "vitest";
import {
  MAX_PHOTO_TASKS_PER_SCAN,
  buildInquiryReply,
  buildPhotoReply,
  decodeJpegDataUrl,
  isNotReceivedMessage,
  pickOrderForSender,
  pickPhotoTasks,
  safeLine,
} from "@/lib/delivery-photo/core";

describe("isNotReceivedMessage", () => {
  it.each([
    "Hi, I haven't received my order yet",
    "My package never arrived",
    "Where is my package??",
    "It says delivered but nothing is here, I did not receive it",
    "Tracking says delivered but I didn't get it",
    "my parcel is missing",
    "Paket ist nicht angekommen",
    "Wo ist mein Paket?",
  ])("detects: %s", (text) => {
    expect(isNotReceivedMessage(text)).toBe(true);
  });

  it.each([
    "Does this come in blue?",
    "Received it today, thanks a lot!",
    "Can you ship to Canada?",
    "Is it compatible with iPhone 15?",
  ])("ignores: %s", (text) => {
    expect(isNotReceivedMessage(text)).toBe(false);
  });
});

describe("buildPhotoReply", () => {
  it("mentions the delivery date and the attached photo", () => {
    const r = buildPhotoReply("en", "Delivered November 28", "Your package was left near the front door or porch.");
    expect(r).toContain("(Delivered November 28)");
    expect(r).toContain("front door");
    expect(r).toContain("photo");
  });

  it("never leaks the supplier name from page text", () => {
    const r = buildPhotoReply("en", "Delivered by Amazon Nov 28", "Left at amazon locker");
    expect(r).not.toMatch(/amazon/i);
  });

  it("writes German for EBAY_DE stores", () => {
    expect(buildPhotoReply("de", null, null)).toContain("zugestellt");
  });
});

describe("safeLine", () => {
  it("drops links and empty text", () => {
    expect(safeLine("see https://x.y")).toBeNull();
    expect(safeLine("   ")).toBeNull();
    expect(safeLine("Delivered  Nov 28")).toBe("Delivered Nov 28");
  });
});

describe("decodeJpegDataUrl", () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 1)]);

  it("accepts a real JPEG", () => {
    const out = decodeJpegDataUrl(`data:image/jpeg;base64,${jpeg.toString("base64")}`);
    expect(out?.length).toBe(jpeg.length);
  });

  it("rejects other types, fake bytes and tiny files", () => {
    expect(decodeJpegDataUrl(`data:image/png;base64,${jpeg.toString("base64")}`)).toBeNull();
    expect(decodeJpegDataUrl(`data:image/jpeg;base64,${Buffer.alloc(2000, 1).toString("base64")}`)).toBeNull();
    expect(decodeJpegDataUrl(`data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff]).toString("base64")}`)).toBeNull();
  });
});

describe("pickPhotoTasks", () => {
  const url = "https://www.amazon.com/progress-tracker/package?orderId=1";

  it("only picks delivered orders we know, with a tracking page", () => {
    const tasks = pickPhotoTasks(
      [
        { amazonOrderId: "111-1111111-1111111", delivered: true, trackingUrls: [url] },
        { amazonOrderId: "222-2222222-2222222", delivered: false, trackingUrls: [url] },
        { amazonOrderId: "333-3333333-3333333", delivered: true, trackingUrls: [] },
        { amazonOrderId: "444-4444444-4444444", delivered: true, trackingUrls: [url] },
      ],
      [
        { id: "o1", amazonOrderId: "111-1111111-1111111" },
        { id: "o2", amazonOrderId: "222-2222222-2222222" },
        { id: "o3", amazonOrderId: "333-3333333-3333333" },
      ]
    );
    expect(tasks).toEqual([{ orderId: "o1", amazonOrderId: "111-1111111-1111111", trackingUrl: url }]);
  });

  it("caps tasks per scan", () => {
    const scanned = Array.from({ length: 12 }, (_, i) => ({
      amazonOrderId: `111-1111111-${String(i).padStart(7, "0")}`,
      delivered: true,
      trackingUrls: [url],
    }));
    const orders = scanned.map((s, i) => ({ id: `o${i}`, amazonOrderId: s.amazonOrderId }));
    expect(pickPhotoTasks(scanned, orders)).toHaveLength(MAX_PHOTO_TASKS_PER_SCAN);
  });
});

describe("pickOrderForSender", () => {
  it("matches the buyer username case-insensitively", () => {
    const r = pickOrderForSender([{ id: "a", buyerUsername: "jane_b" }, { id: "b", buyerUsername: "bob" }], "Jane_B");
    expect(r?.id).toBe("a");
  });

  it("falls back to a single order with no stored username", () => {
    expect(pickOrderForSender([{ id: "a", buyerUsername: null }], "someone")?.id).toBe("a");
  });

  it("refuses to guess between several orders", () => {
    expect(pickOrderForSender([{ id: "a", buyerUsername: null }, { id: "b", buyerUsername: null }], "x")).toBeNull();
    expect(pickOrderForSender([{ id: "a", buyerUsername: "other" }], "x")).toBeNull();
  });
});

describe("buildInquiryReply", () => {
  it("mentions the photo only when it was actually sent", () => {
    expect(buildInquiryReply("en", "Delivered Nov 28", null, true)).toContain("delivery photo");
    expect(buildInquiryReply("en", "Delivered Nov 28", null, false)).not.toContain("photo");
  });

  it("keeps the supplier name out", () => {
    expect(buildInquiryReply("en", "Delivered by Amazon", "amazon hub locker", true)).not.toMatch(/amazon/i);
  });
});
