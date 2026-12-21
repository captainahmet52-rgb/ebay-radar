import { describe, it, expect } from "vitest";
import { parseEbayNoticeHeaders, parseMyMessageBodies, htmlToPlainText } from "@/lib/ebay/trading-parser";
import { classifyNotice, ownerNoticeText, customerNoticeText } from "@/lib/ebay/notices-core";

const HEADERS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<GetMyMessagesResponse xmlns="urn:ebay:apis:eBLBaseComponents">
  <Ack>Success</Ack>
  <Messages>
    <Message>
      <Sender>eBay</Sender><RecipientUserID>za_bdnz_q1y</RecipientUserID>
      <Subject>Your listing privileges have been restricted</Subject>
      <MessageID>900001</MessageID><Read>false</Read>
      <ReceiveDate>2026-12-20T09:15:00.000Z</ReceiveDate>
      <Folder><FolderID>0</FolderID></Folder>
    </Message>
    <Message>
      <Sender>buyer_joe</Sender><Subject>Is it new?</Subject><MessageID>900002</MessageID>
      <ReceiveDate>2026-12-20T10:00:00.000Z</ReceiveDate>
    </Message>
    <Message>
      <Sender>EBAY</Sender><Subject>Seller news</Subject><MessageID>900003</MessageID>
      <ReceiveDate>2026-12-19T10:00:00.000Z</ReceiveDate>
    </Message>
    <Message><Sender>ebayfan99</Sender><Subject>spoof</Subject><MessageID>900004</MessageID></Message>
  </Messages>
  <PaginationResult><TotalNumberOfPages>2</TotalNumberOfPages><TotalNumberOfEntries>150</TotalNumberOfEntries></PaginationResult>
</GetMyMessagesResponse>`;

const BODIES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<GetMyMessagesResponse xmlns="urn:ebay:apis:eBLBaseComponents">
  <Ack>Success</Ack>
  <Messages>
    <Message>
      <Sender>eBay</Sender><Subject>Selling limit reached</Subject><MessageID>900001</MessageID>
      <ReceiveDate>2026-12-20T09:15:00.000Z</ReceiveDate>
      <Text><![CDATA[<html><head><style>p{color:red}</style></head><body><p>Hello,</p><p>You&#39;ve reached your <b>selling limit</b> &amp; cannot list more.</p><script>alert(1)</script><br>Contact help@ebay.com</body></html>]]></Text>
    </Message>
    <Message>
      <Sender>eBay</Sender><Subject>Escaped</Subject><MessageID>900003</MessageID>
      <Text>&lt;p&gt;Policy &amp;amp; notice&lt;/p&gt;</Text>
    </Message>
  </Messages>
</GetMyMessagesResponse>`;

describe("parseEbayNoticeHeaders", () => {
  it("keeps only exact eBay sender, case-insensitive", () => {
    const r = parseEbayNoticeHeaders(HEADERS_XML);
    expect(r.headers.map((h) => h.messageId)).toEqual(["900001", "900003"]);
    expect(r.headers[0]).toMatchObject({ subject: "Your listing privileges have been restricted", receivedAt: "2026-12-20T09:15:00.000Z" });
    expect(r.totalPages).toBe(2);
  });
  it("throws with eBay code and messages on Ack=Failure (no silent empty list)", () => {
    const xml = `<GetMyMessagesResponse xmlns="urn:ebay:apis:eBLBaseComponents"><Ack>Failure</Ack>
      <Errors><ShortMessage>Auth token is hard expired.</ShortMessage><LongMessage>Expired IAF token.</LongMessage><ErrorCode>932</ErrorCode></Errors>
    </GetMyMessagesResponse>`;
    expect(() => parseEbayNoticeHeaders(xml)).toThrow(/\[932\].*Auth token is hard expired.*Expired IAF token/);
    expect(() => parseMyMessageBodies(xml)).toThrow(/932/);
    expect(() => parseEbayNoticeHeaders("<GetMyMessagesResponse><Ack>Failure</Ack></GetMyMessagesResponse>")).toThrow(/Ack=Failure/);
  });
  it("throws on unparseable or unexpected responses", () => {
    expect(() => parseEbayNoticeHeaders("not xml <<<")).toThrow(/GetMyMessages/);
    expect(() => parseEbayNoticeHeaders("<html><body>502 Bad Gateway</body></html>")).toThrow(/GetMyMessages/);
  });
});

describe("parseMyMessageBodies", () => {
  // 2026-12-21 canlı hata: gerçek eBay mesajları kaçışlı HTML'dir, kütüphanenin 1000 entity sınırını aşar.
  it("binlerce kaçışlı HTML etiketi içeren mesajı okur", () => {
    const html = "&lt;p&gt;Your account is on hold&lt;/p&gt;".repeat(2000);
    const [m] = parseMyMessageBodies(
      `<GetMyMessagesResponse><Ack>Success</Ack><Messages><Message><MessageID>1</MessageID><Sender>eBay</Sender><Text>${html}</Text></Message></Messages></GetMyMessagesResponse>`
    );
    expect(m.body).toContain("Your account is on hold");
  });

  it("strips html, scripts, styles and masks emails", () => {
    const [a] = parseMyMessageBodies(BODIES_XML);
    expect(a.messageId).toBe("900001");
    expect(a.body).toContain("You've reached your selling limit & cannot list more.");
    expect(a.body).not.toMatch(/<|alert|color:red|help@ebay/);
    expect(a.body).toContain("[e-posta]");
  });
  it("handles entity-escaped html bodies", () => {
    const b = parseMyMessageBodies(BODIES_XML)[1];
    expect(b.body).toBe("Policy & notice");
  });
});

describe("htmlToPlainText", () => {
  it("caps length", () => {
    const t = htmlToPlainText(`<p>${"a".repeat(500)}</p>`, 100);
    expect(t.length).toBe(100);
    expect(t.endsWith("…")).toBe(true);
  });
});

describe("classifyNotice", () => {
  const FREEZE_SUBJECT = "Take action now to restore your payouts and get back to selling on eBay";
  const freezeBody = (apos: string) =>
    `Hi Mehmet, Due to unusual selling activity detected on your account, your payouts are on hold, and you can${apos}t currently create new listings or revise live listings. In addition, all of your listings have temporarily been hidden from shoppers and buyers. Follow the steps below and your selling privileges and your listings will be restored.`;

  it.each(["'", "\u2019"])("real account freeze is restriction (apostrophe %j)", (apos) => {
    expect(classifyNotice(FREEZE_SUBJECT, freezeBody(apos))).toBe("restriction");
  });

  it.each([
    ["Shop confidently, shop eBay: The secure choice!", "Buy with confidence. Learn more about our privacy policy. Restrictions apply."],
    ["Payoneer has verified your information", "Your Payoneer account is ready. You can now receive payouts. Learn more about account protection."],
    ["Welcome! You\u2019re almost ready to sell!", "Finish setup. Learn more about account protection . eBay is committed to your privacy. Learn more about our privacy notice and user agreement"],
    ["Start navigating eBay like a pro, Mehmet", "Tips for new sellers. See our privacy policy and user agreement. Some restrictions apply."],
    ["A new device is using your account", "Was this you? If not, learn about account protection."],
  ])("real non-alert message is other: %s", (subject, body) => {
    expect(classifyNotice(subject, body)).toBe("other");
  });

  it("newsletter footer with privacy policy and restrictions apply stays other", () => {
    expect(
      classifyNotice(
        "Fresh deals picked for you",
        "Great prices this week. See our privacy policy. Offer valid while supplies last, restrictions apply. Your account protection settings are available in Settings."
      )
    ).toBe("other");
  });

  it.each([
    ["Your listing privileges have been restricted", "", "restriction"],
    ["Action required", "We have suspended your account. Your account has been restricted.", "restriction"],
    ["Error 25019 on your listing", "", "restriction"],
    ["Your selling limits", "", "limit"],
    ["Update", "You have reached your monthly selling limit of 10 items.", "limit"],
    ["Verkaufslimit erreicht", "", "limit"],
    ["Hinweis", "Ihr Konto wurde eingeschränkt.", "restriction"],
    ["Notice about your item", "We removed your listing because it violates our Prohibited Items policy.", "policy"],
    ["We removed your listing", "", "policy"],
  ])("%s -> %s", (subject, body, kind) => {
    expect(classifyNotice(subject, body)).toBe(kind);
  });
  it("restriction outranks limit and policy", () => {
    expect(classifyNotice("Account restricted", "selling limit policy")).toBe("restriction");
  });
});

describe("alert texts", () => {
  it("owner text is plain Turkish with store, subject and ~200 char excerpt", () => {
    const t = ownerNoticeText("za_bdnz_q1y", "restriction", "Listing restricted", "x ".repeat(300));
    expect(t.startsWith(`za_bdnz_q1y: eBay'den kısıtlama mesajı geldi — "Listing restricted". `)).toBe(true);
    expect(t.length).toBeLessThan(330);
  });
  it("customer text points to the panel and masks emails", () => {
    const t = customerNoticeText("shop1", "limit", "Selling limit", "Write to a@b.com");
    expect(t).toContain("satış limiti");
    expect(t).toContain("panel > Mesajlar");
    expect(t).not.toContain("a@b.com");
  });
});
