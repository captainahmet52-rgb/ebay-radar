import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  accountFind: vi.fn(), accountUpdate: vi.fn(), messageCreate: vi.fn(), messageUpdate: vi.fn(),
  getValidToken: vi.fn(), generateText: vi.fn(), isTextAiConfigured: vi.fn(),
  notifyUserTelegram: vi.fn(), getUnansweredQuestions: vi.fn(), replyToQuestion: vi.fn(),
  isNotReceivedMessage: vi.fn(), tryDeliveryPhotoReply: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: {
  ebayAccount: { findUnique: mocks.accountFind, update: mocks.accountUpdate },
  ebayBuyerMessage: { create: mocks.messageCreate, update: mocks.messageUpdate },
} }));
vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: mocks.getValidToken }));
vi.mock("@/lib/ai/text-llm", () => ({ generateText: mocks.generateText, isTextAiConfigured: mocks.isTextAiConfigured }));
vi.mock("@/lib/telegram", () => ({ notifyUserTelegram: mocks.notifyUserTelegram }));
vi.mock("@/lib/ebay/trading", () => ({ getUnansweredQuestions: mocks.getUnansweredQuestions, replyToQuestion: mocks.replyToQuestion }));
vi.mock("@/lib/delivery-photo/core", () => ({ isNotReceivedMessage: mocks.isNotReceivedMessage }));
vi.mock("@/lib/delivery-photo/service", () => ({ tryDeliveryPhotoReply: mocks.tryDeliveryPhotoReply }));

import { syncAccountMessages } from "@/lib/ebay/buyer-messages";

const message = { messageId: "m1", itemId: "i1", senderId: "buyer", subject: "Question", body: "What color is it?", createdAt: "2026-12-30T10:00:00Z", itemTitle: "Blue Lamp" };

describe("syncAccountMessages", () => {
  let autoReplyEnabled = true;
  beforeEach(() => {
    vi.clearAllMocks();
    autoReplyEnabled = true;
    mocks.accountFind.mockImplementation(async () => ({ id: "a1", userId: "u1", ebayUserId: "seller", ebayUsername: "shop", marketplace: "EBAY_US", messagesSyncedAt: null, user: { ebayAutoReplyEnabled: autoReplyEnabled } }));
    mocks.accountUpdate.mockResolvedValue({});
    mocks.messageCreate.mockResolvedValue({ id: "record1" });
    mocks.messageUpdate.mockResolvedValue({});
    mocks.getValidToken.mockResolvedValue("token");
    mocks.getUnansweredQuestions.mockResolvedValue([message]);
    mocks.isNotReceivedMessage.mockReturnValue(false);
    mocks.tryDeliveryPhotoReply.mockResolvedValue({ sent: false, reason: "not_found" });
    mocks.isTextAiConfigured.mockReturnValue(true);
    mocks.generateText.mockResolvedValue('{"category":"question","reply":"It is blue."}');
    mocks.replyToQuestion.mockResolvedValue({ ack: "Success", errors: [] });
    mocks.notifyUserTelegram.mockResolvedValue(undefined);
  });

  it("sends a safe product answer and records replied", async () => {
    await syncAccountMessages("a1");
    expect(mocks.replyToQuestion).toHaveBeenCalledOnce();
    expect(mocks.messageUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "replied" }) }));
  });

  it("does not send forbidden replies and records escalated", async () => {
    mocks.generateText.mockResolvedValue('{"category":"question","reply":"See https://example.com"}');
    await syncAccountMessages("a1");
    expect(mocks.replyToQuestion).not.toHaveBeenCalled();
    expect(mocks.messageUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "escalated" }) }));
  });

  it("escalates when text AI is not configured", async () => {
    mocks.isTextAiConfigured.mockReturnValue(false);
    await syncAccountMessages("a1");
    expect(mocks.generateText).not.toHaveBeenCalled();
    expect(mocks.messageUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "escalated" }) }));
  });

  it("records failed when text generation throws", async () => {
    mocks.generateText.mockRejectedValue(new Error("AI unavailable"));
    await syncAccountMessages("a1");
    expect(mocks.replyToQuestion).not.toHaveBeenCalled();
    expect(mocks.messageUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "failed" }) }));
  });

  it("escalates photo requests without calling text AI", async () => {
    mocks.getUnansweredQuestions.mockResolvedValue([{ ...message, body: "Can you send photos?" }]);
    await syncAccountMessages("a1");
    expect(mocks.generateText).not.toHaveBeenCalled();
    expect(mocks.messageUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "escalated" }) }));
  });

  it("escalates when automatic replies are disabled", async () => {
    autoReplyEnabled = false;
    await syncAccountMessages("a1");
    expect(mocks.replyToQuestion).not.toHaveBeenCalled();
    expect(mocks.messageUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "escalated" }) }));
  });
});
