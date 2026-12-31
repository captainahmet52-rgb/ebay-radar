import { describe, it, expect } from "vitest";
import { parseMemberMessages, xmlEscape } from "@/lib/ebay/trading-parser";
import { parseDecision, quickCategory, telegramText } from "@/lib/ebay/buyer-messages";
import { isValidChatId } from "@/lib/telegram";

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<GetMemberMessagesResponse xmlns="urn:ebay:apis:eBLBaseComponents">
  <Ack>Success</Ack>
  <MemberMessage>
    <MemberMessageExchange>
      <Item><ItemID>123</ItemID><Title>Blue Lamp</Title></Item>
      <Question>
        <MessageID>m1</MessageID><SenderID>buyer1</SenderID>
        <Subject>Size?</Subject><Body>How tall is it?</Body>
        <QuestionType>General</QuestionType>
      </Question>
      <MessageStatus>Unanswered</MessageStatus>
      <CreationDate>2026-12-01T10:00:00.000Z</CreationDate>
    </MemberMessageExchange>
    <MemberMessageExchange>
      <Question><MessageID>m2</MessageID><Body></Body></Question>
    </MemberMessageExchange>
  </MemberMessage>
  <HasMoreItems>true</HasMoreItems>
</GetMemberMessagesResponse>`;

describe("parseMemberMessages", () => {
  it("parses questions and skips empty bodies", () => {
    const r = parseMemberMessages(XML);
    expect(r.hasMore).toBe(true);
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0]).toMatchObject({ messageId: "m1", itemId: "123", senderId: "buyer1", body: "How tall is it?" });
  });

  it("returns empty on Failure or invalid xml", () => {
    expect(parseMemberMessages("<GetMemberMessagesResponse><Ack>Failure</Ack></GetMemberMessagesResponse>").messages).toEqual([]);
    expect(parseMemberMessages("not xml <<<").messages).toEqual([]);
  });

  it("xmlEscape escapes special chars", () => {
    expect(xmlEscape(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&apos;");
  });
});

describe("parseDecision", () => {
  it("keeps a safe reply for question", () => {
    const d = parseDecision('{"category":"question","reply":"It is 30 cm tall. Thanks!"}');
    expect(d).toEqual({ category: "question", reply: "It is 30 cm tall. Thanks!" });
  });

  it("drops reply for return/complaint", () => {
    expect(parseDecision('{"category":"return","reply":"Sure"}').reply).toBeNull();
  });

  it("escalates replies with links, emails, phones or supplier names", () => {
    for (const bad of ["See https://x.com", "mail me a@b.com", "call +1 555 123 4567", "We ship from Amazon"]) {
      expect(parseDecision(JSON.stringify({ category: "question", reply: bad })).reply).toBeNull();
    }
  });

  it("throws on non-json output", () => {
    expect(() => parseDecision("hello")).toThrow();
  });

  it("rejects replies that promise a later follow-up", () => {
    for (const reply of ["I will get back to you", "I will check", "I will let you know", "Ich melde mich", "Ich prüfe das"]) {
      expect(parseDecision(JSON.stringify({ category: "question", reply }))).toEqual({ category: "other", reply: null });
    }
  });
});

describe("quickCategory", () => {
  it("detects return and complaint keywords", () => {
    expect(quickCategory("I want a refund please")).toBe("return");
    expect(quickCategory("item arrived damaged")).toBe("complaint");
    expect(quickCategory("Ware nicht angekommen")).toBe("complaint");
    expect(quickCategory("what color is it?")).toBeNull();
  });

  it("keeps explicit photo and video requests for a person", () => {
    expect(quickCategory("Hi, can I see a photo of the front and back of this book please?")).toBe("other");
  });

  it("routes picture frame mentions to a person and leaves color questions alone", () => {
    expect(quickCategory("Does this picture frame fit a 5x7?" )).toBe("other");
    expect(quickCategory("what color is it?")).toBeNull();
  });
});

describe("telegramText", () => {
  const msg = parseMemberMessages(XML).messages[0];
  it("shows reply when auto-replied", () => {
    const t = telegramText("shop", msg, { category: "question", reply: "30 cm" }, true);
    expect(t).toContain("otomatik cevaplandı");
    expect(t).toContain("Cevap: 30 cm");
  });
  it("asks the owner when escalated", () => {
    const t = telegramText("shop", msg, { category: "complaint", reply: null }, false);
    expect(t).toContain("SENİN cevabın gerekiyor");
    expect(t).not.toContain("Cevap:");
  });
});

describe("isValidChatId", () => {
  it("accepts numeric ids incl. negative groups", () => {
    expect(isValidChatId("123456789")).toBe(true);
    expect(isValidChatId("-1001234567890")).toBe(true);
    expect(isValidChatId("abc")).toBe(false);
    expect(isValidChatId("12")).toBe(false);
  });
});
