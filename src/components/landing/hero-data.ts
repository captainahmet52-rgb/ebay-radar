// Hero sahnesindeki 8 kutunun örnek içeriği. Rakamlar ve mesajlar GÖSTERİM amaçlıdır;
// sahnede "örnek" etiketiyle sunulur, gerçek müşteri verisi değildir.

export type ChipTone = "octo" | "cap" | "tag" | "sky";

/** Sol dört kol, sağ dört kol; sıra kutu sırasıyla aynı. */
export const ARMS: { c: ChipTone; d: string }[] = [
  { c: "octo", d: "M430 215 C360 120 330 75 250 75" },
  { c: "cap", d: "M410 250 C350 215 310 205 250 205" },
  { c: "tag", d: "M410 300 C350 330 310 335 250 335" },
  { c: "sky", d: "M440 340 C380 430 330 465 250 465" },
  { c: "octo", d: "M570 215 C640 120 670 75 750 75" },
  { c: "cap", d: "M590 250 C650 215 690 205 750 205" },
  { c: "tag", d: "M590 300 C650 330 690 335 750 335" },
  { c: "sky", d: "M560 340 C620 430 670 465 750 465" },
];

interface HeroPlatform {
  labels: string[];
  msgs: string[][];
}

export const HERO_PLATFORMS: HeroPlatform[] = [
  {
    labels: ["Ürün bulma", "Depo", "İlan", "Stok", "Fiyat", "Sipariş", "Amazon alımı", "Takip"],
    msgs: [
      ["Rakipte 1.163 satış görüldü", "Rakipte 574 satış görüldü: depolama kutusu", "Rakipte 2.318 satış görüldü: etiket rulosu", "Rakipte 906 satış görüldü: bayrak vitrini"],
      ["Prime depoya eklendi", "Prime depoya eklendi: 6'lı kutu seti", "Normal depoya eklendi: etiket rulosu", "Satış kanıtı doğrulandı, depoda"],
      ["İlan yayında, ABD konumlu", "Başlık ve görseller hazır, ilan açılıyor", "İlan yayında: taşıma çantası, ABD konumlu", "Bugün 20 ilan yüklendi"],
      ["Amazon stok kontrolü: var", "Stok kontrolü: var, 14 adet", "Stok bitti, ilan miktarı 0 yapıldı", "Stok geri geldi, ilan açıldı"],
      ["Amazon 29,44 $ oldu, eBay 55,99 $ kaldı", "Amazon 25,40 $ oldu, eBay 36,90 $ yapıldı", "Amazon 12,75 $ oldu, eBay 22,49 $ kaldı", "Amazon 18,20 $ oldu, eBay 29,95 $ kaldı"],
      ["Yeni sipariş geldi", "Yeni sipariş: etiket rulosu, 1 adet", "Yeni sipariş: 2 adet taşıma çantası", "Yeni sipariş geldi, ABD'ye gidecek"],
      ["Amazon siparişi verildi", "Amazon siparişi verildi, adres eBay'den alındı", "Amazon siparişi verildi: 24,10 $", "Alım onaylandı, kargo bekleniyor"],
      ["Takip numarası eBay'e yüklendi", "Takip yüklendi, alıcıya bildirim gitti", "Takip numarası eBay'e yüklendi: UPS", "Takip numarası eBay'e yüklendi: USPS"],
    ],
  },
  {
    labels: ["Depo", "Kurallar", "Marka ve kısıt", "Maliyet fiyatı", "Listeleme", "Stok ve fiyat", "Sipariş", "Doğrulama"],
    msgs: [
      ["Ortak depodan 14 kazanan ürün seçildi", "Depoda 1.248 uygun ürün var", "Satış kanıtlı 9 yeni ürün depoya geldi", "Prime depodan 6 ürün aday oldu"],
      ["Kurala uyan ürün: 9 / 14", "Kural kontrolü: kâr payı yeterli", "Kurala uymayan 5 ürün dışarıda kaldı", "Kural kontrolü: fiyat aralığı uygun"],
      ["Marka ve kısıt kontrolü: temiz", "Marka kontrolünde 3 ürün elendi", "Kısıtlı ürün listesi kontrol edildi", "Marka kontrolü: izin gerekmiyor"],
      ["ABD pazarı: maliyet 14,20 $, satış 28,00 $", "UK pazarı: maliyet 11,80 £, satış 24,50 £", "DE pazarı: maliyet 12,40 €, satış 25,90 €", "Pazar ücreti ve kargo maliyete eklendi"],
      ["Listeleme gönderildi: ABD pazarı", "312 ürün listelendi", "Listeleme yayında: UK pazarı", "Listeleme gönderildi: Almanya pazarı"],
      ["Stok ve fiyat eşitlendi", "Fiyat eşitlendi: 28,00 $ yerine 29,40 $", "Stok bitti, listeleme durduruldu", "Stok geri geldi, listeleme açıldı"],
      ["Yeni sipariş geldi", "Yeni sipariş: ABD pazarı, 1 adet", "Yeni sipariş: UK pazarı, 2 adet", "Sipariş panelde görünüyor"],
      ["Sipariş anında ürün yeniden doğrulandı", "Doğrulama temiz, alım için hazır", "Otomatik alım açık, sipariş verildi", "Fiyat değişmiş, sipariş onaya düştü"],
    ],
  },
  {
    labels: ["Fotoğraf", "Metin", "Görseller", "Katalog", "Sıra", "Eklenti", "Sipariş", "Tedarikçi"],
    msgs: [
      ["1 fotoğraf yüklendi: seramik kupa", "Fotoğraf yüklendi: mum kavanozu", "Fotoğraf yüklendi: makrome duvar süsü", "Fotoğraf yüklendi: sabun seti"],
      ["Başlık ve açıklama hazırlandı", "Başlık hazır: El yapımı seramik kupa, 350 ml", "Açıklama yazıldı, etiketler eklendi", "Metin hazır, düzenlemeye açık"],
      ["3 sahne görseli üretildi, ürün aynı kaldı", "Ahşap masa sahnesi hazır", "Pencere kenarı sahnesi hazır", "Mutfak rafı sahnesi hazır"],
      ["Üretim kategorisi: seramik", "Fiyat rehberi: 24 $ ile 32 $ arası", "Kategori seçildi: mum ve kokular", "Katalog fiyatı uygulandı: 27,50 $"],
      ["Yükleme sırasında 6 ürün var", "Sıradaki ürün yükleniyor", "Ürün yayında, sırada 5 ürün kaldı", "Sıra boşaldı, 12 ürün yayında"],
      ["Eklenti VDS'te çalışıyor", "Bilgisayar kapalı, yükleme sürüyor", "Eklenti yeni ürünü sıraya aldı", "Eklenti: son yükleme başarılı"],
      ["Yeni sipariş panele toplandı", "Yeni sipariş: seramik kupa, 2 adet", "Yeni sipariş: mum kavanozu seti", "3 sipariş panelde bekliyor"],
      ["Sipariş tedarikçiye iletildi", "Kargo etiketi hazırlandı", "Takip numarası alındı", "Takip numarası siparişe işlendi"],
    ],
  },
  {
    labels: ["Depo", "Ürün yükleme", "Fiyat", "Mağaza kurulumu", "Meta reklamları", "Sipariş", "Stok sorunu", "Takip"],
    msgs: [
      ["Ortak depo mağazana bağlı", "Depodan 24 ürün seçildi", "Depoda satış kanıtlı 9 yeni ürün var", "Depo bağlantısı kontrol edildi"],
      ["AI metni ve görselleriyle 12 ürün yüklendi", "Ürün yüklendi: taşıma çantası seti", "Görseller hazırlanıyor: 4 ürün", "Ürün açıklaması yazıldı"],
      ["Reklam payı dahil fiyat: 28,00 $", "Fiyat güncellendi: reklam payı 5,60 $", "Kâr payı korunarak fiyat 29,90 $ oldu", "Fiyat: ürün, kargo, reklam ve kâr payı"],
      ["Politikalar ve sayfalar kuruldu", "İade politikası eklendi", "Hakkımızda ve iletişim sayfaları hazır", "Mağaza kurulumu tamamlandı"],
      ["Meta reklamı: harcama 412 $, satış 1.265 $", "Bu hafta satış harcamanın 3,1 katı", "Zayıf reklam işaretlendi", "Reklam harcaması: bugün 58 $"],
      ["Yeni sipariş geldi", "Yeni sipariş: 2 ürün, 63,40 $", "Otomatik alım açık, sipariş verildi", "Sipariş panelde görünüyor"],
      ["Stok sorunu bulundu, sipariş beklemede", "Müşteri koruması: alıcıya bilgi hazırlandı", "Stok geri geldi, sipariş devam ediyor", "Stok kontrolü: sorun yok"],
      ["Takip numarası mağazaya işlendi", "Takip numarası müşteriye gönderildi", "Kargo yolda, takip güncellendi", "Takip numarası mağazaya işlendi: UPS"],
    ],
  },
];
