import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  runOpsWatch: vi.fn(),
  sendDailySummary: vi.fn(),
  refreshAllAccountLimits: vi.fn(),
  retryIncompleteSellerSetups: vi.fn(),
  syncAllReturnPolicies: vi.fn(),
  cleanupOldListingEvents: vi.fn(),
}));

vi.mock("@/lib/ops/watch", () => ({
  runOpsWatch: mocks.runOpsWatch,
  sendDailySummary: mocks.sendDailySummary,
}));
vi.mock("@/lib/ebay/selling-limits", () => ({ refreshAllAccountLimits: mocks.refreshAllAccountLimits }));
vi.mock("@/lib/ebay/setup-retry", () => ({
  retryIncompleteSellerSetups: mocks.retryIncompleteSellerSetups,
  syncAllReturnPolicies: mocks.syncAllReturnPolicies,
}));
vi.mock("@/lib/listing-events", () => ({ cleanupOldListingEvents: mocks.cleanupOldListingEvents }));

import { processOpsWatch } from "../worker/jobs/ops-watch";

function fakeJob(name: string) {
  return { name, log: vi.fn().mockResolvedValue(undefined) } as never;
}

describe("ops-watch depot-seed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.runOpsWatch.mockResolvedValue([]);
  });

  it("does not run runOpsWatch for a leftover depot-seed job", async () => {
    const job = fakeJob("depot-seed");
    await processOpsWatch(job);
    expect(mocks.runOpsWatch).not.toHaveBeenCalled();
    expect((job as { log: ReturnType<typeof vi.fn> }).log).toHaveBeenCalledTimes(1);
  });

  it("still runs runOpsWatch for the default watch job", async () => {
    await processOpsWatch(fakeJob("watch"));
    expect(mocks.runOpsWatch).toHaveBeenCalledTimes(1);
  });
});
