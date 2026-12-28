import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  find: vi.fn(), update: vi.fn(), updateMany: vi.fn(), createJob: vi.fn(), getJob: vi.fn(), plan: vi.fn(), check: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { product: { findUnique: mocks.find, update: mocks.update, updateMany: mocks.updateMany } } }));
vi.mock("@/lib/sharkapi", async (orig) => ({
  ...(await orig<typeof import("@/lib/sharkapi")>()),
  isSharkApiConfigured: () => true, createJob: mocks.createJob, getJob: mocks.getJob,
}));
vi.mock("@/lib/ebay/image-plan", async (orig) => ({ ...(await orig<typeof import("@/lib/ebay/image-plan")>()), generateImagePlan: mocks.plan }));
vi.mock("@/lib/ebay/image-check", () => ({ checkImages: mocks.check }));

import { advanceEbayImages, jobsFromPlan, readJobs, type ImageJob } from "@/lib/ebay/listing-media";

const scenes = (n: number) => Array.from({ length: n }, (_, i) => ({ headline: `Title ${i}`, subline: null, badges: [], scene: "On a table." }));
let row: Record<string, unknown>;
const jobs = () => row.ebayImageJobs as ImageJob[];

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  row = {
    title: "Fan", imageUrl: "https://a/ref.jpg", amazonDetails: null, ebayImageUrls: [], ebayImageStatus: null,
    ebayImageError: null, ebayImageJobs: null, ebayImageStartedAt: null,
  };
  const save = async ({ data }: { data: object }) => { row = { ...row, ...data }; return { count: 1 }; };
  mocks.find.mockImplementation(async () => ({ ...row }));
  mocks.update.mockImplementation(save);
  mocks.updateMany.mockImplementation(save);
  mocks.createJob.mockImplementation(async ({ clientRef }) => ({ id: clientRef, status: "queued", image_url: null, error: null }));
  mocks.getJob.mockImplementation(async (id: string) => ({ id, status: "done", image_url: `https://cdn/${id.split(":").slice(2).join("-")}`, error: null }));
  mocks.plan.mockResolvedValue({ accent: "teal", scenes: scenes(6) });
  mocks.check.mockImplementation(async (_ref, list: unknown[]) => list.map(() => ({ ok: true, reason: "" })));
});

describe("7 görselli üretim akışı", () => {
  it("7 iş açar, kontrol eder, kapak başta hazır olur", async () => {
    expect(await advanceEbayImages("p1", "de")).toEqual({ state: "pending" });
    expect(mocks.plan.mock.calls[0][0].language).toBe("de");
    expect(mocks.createJob).toHaveBeenCalledTimes(7);
    expect(mocks.createJob.mock.calls[0][0].prompt).toMatch(/white background/i);
    expect(mocks.createJob.mock.calls[1][0].prompt).toContain('"Title 0"');
    const r = await advanceEbayImages("p1");
    expect(r).toMatchObject({ state: "ready" });
    expect(row.ebayImageUrls).toHaveLength(7);
    expect((row.ebayImageUrls as string[])[0]).toBe("https://cdn/main-1");
    expect(mocks.check.mock.calls[0][1][1].texts).toEqual(["Title 0"]);
  });

  it("plan yapılamazsa ürün satırına dokunmaz, iş açmaz", async () => {
    mocks.plan.mockRejectedValue(new Error("kota"));
    expect(await advanceEbayImages("p1")).toEqual({ state: "ai_failed", reason: "kota" });
    expect(mocks.createJob).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("başkası hakkı kaptıysa iş açmaz", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });
    expect(await advanceEbayImages("p1")).toEqual({ state: "pending" });
    expect(mocks.createJob).not.toHaveBeenCalled();
  });

  it("yanlış görsel bir kez yeniden üretilir, yine yanlışsa ilana girmez; doğrular tekrar kontrol edilmez", async () => {
    mocks.check.mockImplementation(async (_r, list: { url: string }[]) => list.map((i) => ({ ok: !i.url.includes("info2"), reason: "yazı farklı" })));
    await advanceEbayImages("p1");
    expect(await advanceEbayImages("p1")).toEqual({ state: "pending" });
    await advanceEbayImages("p1"); // yeniden gönder
    expect(mocks.createJob).toHaveBeenCalledTimes(8);
    const r = await advanceEbayImages("p1");
    expect(r).toMatchObject({ state: "ready" });
    expect(mocks.check.mock.calls[1][1]).toHaveLength(1);
    expect(row.ebayImageUrls).toHaveLength(6);
  });

  it("kapak iki kez yanlışsa yazılı görsel kapak olmaz → failed", async () => {
    mocks.check.mockImplementation(async (_r, list: { url: string }[]) => list.map((i) => ({ ok: !i.url.includes("main"), reason: "ürün farklı" })));
    for (let i = 0; i < 3; i++) await advanceEbayImages("p1");
    expect(await advanceEbayImages("p1")).toMatchObject({ state: "failed" });
  });

  it("kontrol çalışmazsa ilan bekler, yeni iş açılmaz; sonra kaldığı yerden sürer", async () => {
    await advanceEbayImages("p1");
    mocks.check.mockRejectedValueOnce(new Error("AI yok"));
    expect(await advanceEbayImages("p1")).toEqual({ state: "ai_failed", reason: "AI yok" });
    expect(row.ebayImageStatus).toBe("processing");
    expect(await advanceEbayImages("p1")).toMatchObject({ state: "ready" });
    expect(mocks.createJob).toHaveBeenCalledTimes(7);
  });

  it("sahne azsa yazısız yedekler eklenir", () => {
    expect(jobsFromPlan({ accent: "teal", scenes: scenes(1) }, "Fan").map((j) => j.kind)).toEqual(["main", "info1", "lifestyle", "detail"]);
  });

  it("yarıda kalmış eski 3'lü kayıt bozulmadan biter", async () => {
    const old = ["main", "lifestyle", "detail"].map((kind) => ({ kind, jobId: `ebay:p1:${kind}:1`, status: "processing", imageUrl: null, attempts: 1, error: null }));
    row = { ...row, ebayImageStatus: "processing", ebayImageStartedAt: new Date(), ebayImageJobs: old };
    expect(readJobs(old)[0]).toMatchObject({ prompt: null, texts: [], checked: false });
    expect(await advanceEbayImages("p1")).toMatchObject({ state: "ready" });
    expect(jobs()).toHaveLength(3);
    expect(mocks.plan).not.toHaveBeenCalled();
  });
});
