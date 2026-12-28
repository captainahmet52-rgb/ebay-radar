import { afterEach, expect, it, vi } from "vitest";
import { uploadPictureFromUrl } from "@/lib/ebay/picture";

afterEach(() => vi.unstubAllGlobals());

it("görseli Media API sunucusuna gönderir ve eBay adresini döner", async () => {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ imageUrl: "https://i.ebayimg.com/images/g/x/s-l1600.png" }), { status: 201 })
  );
  vi.stubGlobal("fetch", fetchMock);
  expect(await uploadPictureFromUrl("tok", "https://cdn.example/a.png")).toBe("https://i.ebayimg.com/images/g/x/s-l1600.png");
  const [url, init] = fetchMock.mock.calls[0];
  expect(new URL(url).host).toMatch(/^apim\./);
  expect(new URL(url).pathname).toBe("/commerce/media/v1_beta/image/create_image_from_url");
  expect(JSON.parse(init.body)).toEqual({ imageUrl: "https://cdn.example/a.png" });
});

it("eBay reddederse ya da adres dönmezse fırlatır", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("{}", { status: 400 })).mockResolvedValueOnce(new Response("{}", { status: 201 })));
  await expect(uploadPictureFromUrl("tok", "https://cdn.example/a.png")).rejects.toThrow("400");
  await expect(uploadPictureFromUrl("tok", "https://cdn.example/a.png")).rejects.toThrow("görsel adresi");
});
