import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = await mkdtemp(path.join(tmpdir(), "etsy-media-test-"));
vi.stubEnv("ETSY_MEDIA_DIR", dir);
vi.stubEnv("ETSY_MEDIA_PUBLIC_BASE_URL", "https://example.test");
const { saveEtsyImage } = await import("@/lib/etsy/media");

afterAll(async () => {
  vi.unstubAllEnvs();
  if (!path.resolve(dir).startsWith(path.resolve(tmpdir()) + path.sep) || !path.basename(dir).startsWith("etsy-media-test-")) {
    throw new Error("Unexpected temporary directory");
  }
  await rm(dir, { recursive: true, force: true });
});

describe("Etsy media", () => {
  it("saves a valid image under an opaque URL", async () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlXv9sAAAAASUVORK5CYII=", "base64");
    const url = await saveEtsyImage(png);
    expect(url).toMatch(/^https:\/\/example\.test\/api\/etsy\/media\/[0-9a-f-]+\.png$/);
    expect(await readFile(path.join(dir, url.split("/").at(-1)!))).toEqual(png);
  });

  it("rejects invalid files", async () => {
    await expect(saveEtsyImage(Buffer.from("not an image"))).rejects.toThrow("Geçersiz görsel türü");
  });
});
