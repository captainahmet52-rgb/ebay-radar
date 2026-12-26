import { describe, expect, it } from "vitest";
import { addPhotosToDescription, finishListing, stripOwnBrand } from "@/lib/ebay/listing-finish";

const html = (body: string) => `<div style="x">${body}</div>`;

describe("stripOwnBrand", () => {
  it("markayı başlıktan ve görünen metinden siler", () => {
    const r = stripOwnBrand("ANKER - USB C Charger 20W", html("<h2>Anker USB C Charger</h2><li>Anker's compact design</li>"), "Anker");
    expect(r.title).toBe("USB C Charger 20W");
    expect(r.description).toBe(html("<h2>USB C Charger</h2><li>compact design</li>"));
  });
  it("'by X' / 'from X' kalıbında artık kelime bırakmaz", () => {
    const r = stripOwnBrand("USB C Charger by Anker", html("<p>A charger from Anker, small and light.</p>"), "Anker");
    expect(r.title).toBe("USB C Charger");
    expect(r.description).toBe(html("<p>A charger, small and light.</p>"));
  });
  it("etiket ve özniteliklere dokunmaz, kelime parçasını silmez", () => {
    const body = '<img src="https://x/Anker.jpg" alt="Anker"><p>Ankerite stone</p>';
    expect(stripOwnBrand("Ankerite Stone Sample", html(body), "Anker")).toEqual({
      title: "Ankerite Stone Sample",
      description: html(body),
    });
  });
  it("& içeren markayı yakalar", () => {
    const r = stripOwnBrand("Black & Decker Cordless Drill Kit", html("<p>Black &amp; Decker drill &amp; bits</p>"), "Black & Decker");
    expect(r.title).toBe("Cordless Drill Kit");
    expect(r.description).toBe(html("<p>drill &amp; bits</p>"));
  });
  it("başlık 10 karakterin altına düşecekse korur; yer tutucu markada hiçbir şey yapmaz", () => {
    expect(stripOwnBrand("Anker Hub", html("<p>x</p>"), "Anker").title).toBe("Anker Hub");
    expect(stripOwnBrand("Generic Phone Holder", html("<p>Generic</p>"), "Generic")).toEqual({
      title: "Generic Phone Holder",
      description: html("<p>Generic</p>"),
    });
    expect(stripOwnBrand("Phone Holder Stand", "a", null).title).toBe("Phone Holder Stand");
  });
});

describe("stripOwnBrand: boşluk ve uyumluluk bilgisi", () => {
  const desc = (body: string) => stripOwnBrand("Steel Water Bottle 32oz", body, "Acme").description;
  const title = (t: string) => stripOwnBrand(t, "", "Acme").title;

  it("etiketler arasındaki boşluk korunur", () => {
    expect(desc("<p><b>Strong</b> Acme bottle and <i>lid</i></p>")).toBe("<p><b>Strong</b> bottle and <i>lid</i></p>");
    expect(desc("Made by Acme <b>today</b>")).toBe("Made <b>today</b>");
    expect(desc("<p><b>New</b> Acme <i>lid</i></p>")).toBe("<p><b>New</b> <i>lid</i></p>");
  });
  it("açıklamada anlamlı noktalama ve tire kalır", () => {
    expect(desc("<p><b>Lid</b> - fits well, Acme made.</p>")).toBe("<p><b>Lid</b> - fits well, made.</p>");
    expect(desc("<h2>Acme - Steel Bottle</h2><p>Bottle - Acme</p>")).toBe("<h2>Steel Bottle</h2><p>Bottle</p>");
  });
  it.each([
    "Replacement Filter for Acme 500",
    "Compatible with Acme 500",
    "WORKS WITH Acme 500",
    "Fits Acme 500",
    "Fit Acme 500 models",
    "Replaces Acme 500 filter",
    "Fits Acme-100",
    "Pump Head Acme-100",
  ])("uyumluluk markası silinmez: %s", (text) => {
    expect(title(text)).toBe(text);
    expect(desc(`<p>${text}</p>`)).toBe(`<p>${text}</p>`);
  });
  it("aynı metinde hem silinir hem korunur", () => {
    expect(title("Acme Filter for Acme 500")).toBe("Filter for Acme 500");
    expect(desc("<p>Acme filter, fits Acme-100</p>")).toBe("<p>filter, fits Acme-100</p>");
  });
  it("korunacak davranışlar", () => {
    expect(title("Water Bottle by Acme, 2 Pack")).toBe("Water Bottle, 2 Pack");
    expect(title("Acme Steel Water Bottle 32oz")).toBe("Steel Water Bottle 32oz");
  });
});

describe("addPhotosToDescription", () => {
  const urls = Array.from({ length: 8 }, (_, i) => `https://i.ebayimg.com/${i}.jpg`);
  it("en fazla 5 https görseli kapanan div'den önce ekler", () => {
    const out = addPhotosToDescription(html("<p>a</p>"), ["http://x/a.jpg", "javascript:alert(1)", ...urls], "Alt");
    expect(out.match(/<img /g)).toHaveLength(5);
    expect(out).not.toContain("http://x");
    expect(out).not.toContain("javascript");
    expect(out.startsWith('<div style="x"><p>a</p><img ')).toBe(true);
    expect(out.endsWith("</div>")).toBe(true);
  });
  it("URL ve alt kaçışlanır", () => {
    const out = addPhotosToDescription(html(""), ['https://x/a.jpg?a=1&b="><script>'], '"><script>');
    expect(out).not.toContain("<script");
    expect(out).toContain("a=1&amp;b=&quot;");
  });
  it("4000 sınırını aşacak görsel eklenmez, HTML kesilmez", () => {
    const long = urls.map((u) => `${u}?q=${"a".repeat(700)}`);
    const out = addPhotosToDescription(html("p".repeat(2500)), long, "Alt");
    expect(out.length).toBeLessThanOrEqual(4000);
    expect(out.match(/<img /g)).toHaveLength(1);
    expect(out.endsWith("</div>")).toBe(true);
  });
  it("görsel yoksa aynen döner", () => {
    expect(addPhotosToDescription(html("a"), [], "Alt")).toBe(html("a"));
  });
});

describe("finishListing", () => {
  const content = { title: "Anker USB C Charger", description: html("<p>Anker charger</p>"), brand: "Anker" };
  it("ayarlar kapalıyken aynı içerik döner", () => {
    const off = { ebayStripBrand: false, ebayPhotosInDescription: false };
    expect(finishListing(content, "Anker", ["https://x/1.jpg"], off)).toBe(content);
    expect(finishListing(content, "Anker", ["https://x/1.jpg"], null)).toBe(content);
  });
  it("açıkken önce marka, sonra fotoğraf; marka alanı kalır", () => {
    const out = finishListing(content, "Anker", ["https://x/1.jpg"], { ebayStripBrand: true, ebayPhotosInDescription: true });
    expect(out.title).toBe("USB C Charger");
    expect(out.description).toContain('alt="USB C Charger"');
    expect(out.brand).toBe("Anker");
  });
});
