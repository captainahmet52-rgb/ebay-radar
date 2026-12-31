import { describe, expect, it } from "vitest";
import { parseSiteVideoPath, parseYoutubeId, trainingVideoCreate, videosForPanel, videoThumbUrl, youtubeEmbedUrl } from "@/lib/training-videos";

const ID = "dQw4w9WgXcQ";

describe("videosForPanel", () => {
  const videos = (["amazon", "genel", "etsy", "shopify", "ebay"] as const).map((platform) => ({ platform }));
  it("yalnız panel ve genel videolarını sırayı koruyarak döndürür", () => {
    expect(videosForPanel(videos, "ebay").map((v) => v.platform)).toEqual(["genel", "ebay"]);
    expect(videosForPanel(videos, "etsy").map((v) => v.platform)).toEqual(["genel", "etsy"]);
  });
  it("yalnız ebay videoları varken etsy paneli boş döner", () => {
    expect(videosForPanel([{ platform: "ebay" }], "etsy")).toEqual([]);
  });
  it("amazon ve shopify videolarını iki panelde de göstermez", () => {
    expect(videosForPanel([{ platform: "amazon" }, { platform: "shopify" }], "ebay")).toEqual([]);
    expect(videosForPanel([{ platform: "amazon" }, { platform: "shopify" }], "etsy")).toEqual([]);
  });
});

describe("parseYoutubeId", () => {
  it("bilinen link biçimlerinden kimliği çıkarır", () => {
    for (const url of [
      ID,
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?v=${ID}&t=42s`,
      `https://m.youtube.com/watch?v=${ID}`,
      `https://youtu.be/${ID}?si=abc`,
      `youtu.be/${ID}`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube.com/live/${ID}`,
    ]) {
      expect(parseYoutubeId(url)).toBe(ID);
    }
  });

  it("YouTube dışı ya da bozuk linki reddeder", () => {
    expect(parseYoutubeId("https://vimeo.com/123456")).toBeNull();
    expect(parseYoutubeId(`https://evil.com/watch?v=${ID}`)).toBeNull();
    expect(parseYoutubeId(`https://youtube.com.evil.com/watch?v=${ID}`)).toBeNull();
    expect(parseYoutubeId("https://www.youtube.com/watch?v=kisa")).toBeNull();
    expect(parseYoutubeId("")).toBeNull();
    expect(parseYoutubeId("not a url at all")).toBeNull();
  });

  it("gömme adresi çerezsiz YouTube'u kullanır", () => {
    expect(youtubeEmbedUrl(ID)).toBe(`https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&rel=0`);
  });
});

describe("site video paths", () => {
  it("accepts a valid trimmed path", () => {
    expect(parseSiteVideoPath(" /videos/egitim/panel-turu.mp4 ")).toBe("/videos/egitim/panel-turu.mp4");
  });

  it("rejects invalid and external paths", () => {
    for (const path of ["https://evil.com/videos/egitim/a.mp4", "//evil.com/a.mp4", "/videos/egitim/../x.mp4", "/videos/egitim/a.mp4?x=1", "/videos/demo.mp4", ""]) {
      expect(parseSiteVideoPath(path)).toBeNull();
    }
  });

  it("returns the adjacent poster or YouTube thumbnail", () => {
    expect(videoThumbUrl("/videos/egitim/panel-turu.mp4")).toBe("/videos/egitim/panel-turu.jpg");
    expect(videoThumbUrl(ID)).toBe(`https://i.ytimg.com/vi/${ID}/hqdefault.jpg`);
  });
});

describe("trainingVideoCreate", () => {
  it("varsayılan sıra ve yayın durumunu verir", () => {
    const r = trainingVideoCreate.parse({ title: "Başlangıç", url: ID, platform: "etsy" });
    expect(r.sortOrder).toBe(0);
    expect(r.active).toBe(true);
  });

  it("bilinmeyen bölümü reddeder", () => {
    expect(trainingVideoCreate.safeParse({ title: "x y", url: ID, platform: "tiktok" }).success).toBe(false);
  });
});
