import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { CHINA_CATALOG, chinaSearch, chinaSearchKey } from "@/lib/etsy/china-catalog";
import { brandRisk } from "@/lib/etsy/brand-risk";
import { plainTitle, rankItems, typeFit } from "@/lib/etsy/match-rank";
import { BUILTIN_VERO_BRANDS } from "@/lib/ebay/vero";

const search = (query: string) => chinaSearch(chinaSearchKey(query))!;
const risk = (title: string) => brandRisk(title, BUILTIN_VERO_BRANDS);

// Başlıklar 2026-12-24'te canlıdaki gerçek "cake topper" aramasından.
const KIT = "Forsakened C&Chance Tema Doğum Günü Partisi Süslemeleri Arka Plan Afiş Numarası Balon Seti Kek Topper Bebek Duş Parti Malzemeleri";
const CANDLE = "Yeni dijital mum doğum günü numarası kek mum 0 1 2 3 4 5 6 7 8 9 kek Topper kız erkek bebek parti malzemeleri dekorasyon";
const BRIDE = "Gelin ve Damat Figürleri Pasta Süsleri Reçine Bebek Düğün Pastası Süsü Figür Sevgililer Günü Nişan Dekoru Yıldönümü Hediyesi";
const TEA = "30 Çeşit Puer Küçük Kare Karışık Çay Kek Modeli Sanat Süsleri DIY Dekoratif Hatıra Yeni Çok Satan Ürün";

describe("AliExpress sıralaması", () => {
  it("reads Turkish letters", () => {
    expect(plainTitle("Çıkartma, Şamdan & IŞIK İnci")).toBe("cikartma samdan isik inci");
  });
  it("puts real toppers before better selling party kits", () => {
    const items = [
      { title: TEA, soldCount: 500, position: 0 },
      { title: KIT, soldCount: 278, position: 1 },
      { title: BRIDE, soldCount: null, position: 2 },
      { title: CANDLE, soldCount: 25, position: 3 },
    ];
    expect(rankItems(items, search("cake topper")).map((x) => x.title)).toEqual([CANDLE, BRIDE, KIT, TEA]);
    expect(items[0].title).toBe(TEA);
  });
  it("sees the type in suffixed Turkish titles", () => {
    expect(typeFit("Altın Rengi Kristal Şamdanlar Düğün Masa Süslemesi", search("candle holder"))).toBe(2);
    expect(typeFit("Seramik El Boyaması Vazo Yaratıcı Bohem Vazolar", search("ceramic vase"))).toBe(2);
    expect(typeFit("Boncuklu Püsküllü Koyun Anahtarlık Bebek Çanta Süsü", search("keychain"))).toBe(2);
    expect(typeFit("Yüksek Renk Verimliliği Evcil Hayvan Tüy Boyama Kremi", search("dog collar"))).toBe(0);
  });
  it("has plain words for every search", () => {
    for (const { searches } of CHINA_CATALOG) for (const { words } of searches) {
      expect(words.length).toBeGreaterThan(0);
      for (const word of words) expect(word).toBe(plainTitle(word));
    }
  });
});

describe("marka uyarısı", () => {
  it.each([
    KIT,
    "Grand Theft Auto VI Doğum Günü Partisi Dekorasyon Arka Plan Malzemeleri",
    "Çizgi Film Temalı Jujutsu Kaisen Doğum Günü Partisi Dekorasyonu, Anime Gojo-SSatoru Balonları",
    "Oyun L-Little Nightmaresd 3 Doğum Günü Partisi Süslemeleri Balonlar Banner Kek Topper",
    "D-Descendants Wickeds Wonderlanded Prenses Doğum Günü Partisi Dekorasyonu",
    "8'li Octonauts Aksiyon Figürleri Seti Deniz Tabanı Hayvan Oyuncakları",
    "Şapkalı Kedi Temalı Doğum Günü Partisi Malzemeleri: Siyah-Beyaz Yavru Kedi, Dr. Seuss Banner",
    "Futbolcu 10 Arjantin M Doğum Günü Partisi Dekorasyon Arka Planı",
    "Meksikalı Kadın Şarkıcı Temalı Doğum Günü Partisi Süslemeleri",
    "Project Hail Mary Film Doğum Günü Partisi Dekorasyon",
    "Hayvan Hastanesi Anomali Oyunu Doğum Günü Partisi",
    "Steal-an-Egg Oyuncu Temalı Doğum Günü Partisi Malzemeleri",
    "Mıckey Mouse Kupa",
  ])("flags %s", (title) => { expect(risk(title)).toBeTruthy(); });
  it.each([
    CANDLE, BRIDE, TEA,
    "Siyah-Beyaz Yavru Kedi Kupa",
    "Kediler İçin Oyun Topu Seti",
    "USB ile Şarj Edilebilir LED Köpek Tasması",
    "XA98 12 Adet Altın ve Gümüş Taçlı Doğum Günü Pasta Süsü",
    "3D Noel Pasta Süsleri: Noel Baba, Kar Adamı",
    "Kadınlar için Paslanmaz Çelik Kavisli Çubuk Kolye",
  ])("leaves %s alone", (title) => { expect(risk(title)).toBeNull(); });
});
