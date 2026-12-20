import { beforeEach, describe, expect, it, vi } from "vitest";

type Job = { data: Record<string, unknown>; log: (m: string) => void };
let processor: ((job: Job) => Promise<void>) | null = null;

vi.mock("bullmq", () => ({
  Worker: class {
    constructor(_n: string, p: (job: Job) => Promise<void>) {
      processor = p;
    }
    on() {
      return this;
    }
  },
}));

const mocks = vi.hoisted(() => ({ verify: vi.fn(), queueAdd: vi.fn() }));
vi.mock("@/lib/ebay/listing-import", () => ({ verifyMatch: mocks.verify }));
vi.mock("@/lib/queues", () => ({ verifyImportMatchQueue: { add: mocks.queueAdd } }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/scanner/requests", () => ({ enqueueRequests: vi.fn() }));

import { AmazonDataPendingError } from "@/lib/scanner/live-product";
import { createVerifyImportMatchWorker } from "../worker/jobs/verify-import-match";

const run = (data: Record<string, unknown> = {}) => processor!({ data: { importedListingId: "i1", ...data }, log: () => {} });

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.queueAdd.mockResolvedValue({});
  createVerifyImportMatchWorker({} as never);
});

describe("verify-import-match: eklenti verisi bekleniyor", () => {
  it("veri yoksa 15 dk sonra sayaçla yeniden eklenir; 'review'a düşürülmez, iş hata vermez", async () => {
    mocks.verify.mockRejectedValue(new AmazonDataPendingError());
    await expect(run()).resolves.toBeUndefined();
    expect(mocks.queueAdd).toHaveBeenCalledWith(
      "verify-import-match",
      { importedListingId: "i1", waits: 1 },
      { delay: 15 * 60_000, jobId: "verify-import-match-i1-w1" }
    );
  });

  it("sınır dolunca (24 saat) yeniden eklemez", async () => {
    mocks.verify.mockRejectedValue(new AmazonDataPendingError());
    await run({ waits: 96 });
    expect(mocks.queueAdd).not.toHaveBeenCalled();
  });

  it("diğer hatalar yine fırlatılır (BullMQ yeniden dener)", async () => {
    mocks.verify.mockRejectedValue(new Error("x"));
    await expect(run()).rejects.toThrow("x");
  });

  it("başarıda hiçbir şey eklenmez", async () => {
    mocks.verify.mockResolvedValue(undefined);
    await run();
    expect(mocks.queueAdd).not.toHaveBeenCalled();
  });
});
