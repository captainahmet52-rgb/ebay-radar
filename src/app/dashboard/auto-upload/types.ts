// Oto-yükleme sayfasının ortak tipleri ve varsayılanları.

export interface Settings {
  uploadMarginTiers: { upTo: number | null; marginPct: number }[] | null;
  uploadMinProfitAmount: number;
  uploadMaxDeliveryDays: number | null;
  autoUploadEnabled:     boolean;
  uploadSchedule:        string;
  uploadScheduleHour:    number;
  uploadDailyLimit:      number;
  // Aşağıdaki 3 alan + uploadAutoPublish arayüzde GÖSTERİLMEZ (worker okumuyor) ama API şeması
  // zorunlu tuttuğu için olduğu gibi geri gönderilir.
  uploadMinProfit:       number;
  uploadMinMarginPct:    number;
  uploadMinAmazonPrice:  number;
  uploadMaxAmazonPrice:  number;
  uploadPrimeOnly:       boolean;
  uploadSoldWithinDays:  number | null;
  uploadSourceMarket:    string;
  uploadEbaySite:        string;
  uploadProfitMarginPct: number;
  uploadQuantity:        number;
  uploadAutoPublish:     boolean;
  // Uluslararası / çapraz pazar maliyetleri
  ebayIntlFeePct:        number;
  ebayFxFeePct:          number;
  crossExtraPct:         number;
  crossExtraFixed:       number;
  // İlan ayarları
  ebayStripBrand:        boolean;
  ebayPhotosInDescription: boolean;
}

export interface UploadLog {
  id:               string;
  status:           string;
  productsUploaded: number;
  productsSkipped:  number;
  productsChecked:  number;
  errorMessage:     string | null;
  ranAt:            string;
}

/** GET /api/ebay/accounts içinden sayfanın kullandığı alanlar. */
export interface PlanAccount {
  id: string;
  ebayUserId: string;
  marketplace: string;
  isActive: boolean;
  sellingLimitQty: number | null;
  sellingLimitAmount: number | null;
  sellingLimitCurrency: string | null;
  recommendedDailyUpload: number | null;
  dailyUploadLimit: number | null;
  activeListings: number;
  /** Limitin dolan kısmı (eBay adedi sayar: 2 stoklu ilan 2 adettir) */
  limitUsed: { qty: number; amount: number };
  adsEnabled: boolean;
  adRatePct: number;
  ads: { campaignReady: boolean };
  plan: { reasonTr: string; maxItemPriceHint: number | null; monthlyCap?: number | null } | null;
}

export const DEFAULT_SETTINGS: Settings = {
  uploadMarginTiers: null,
  uploadMinProfitAmount: 0,
  uploadMaxDeliveryDays: null,
  autoUploadEnabled:     false,
  uploadSchedule:        "daily",
  uploadScheduleHour:    9,
  uploadDailyLimit:      10,
  uploadMinProfit:       2,
  uploadMinMarginPct:    10,
  uploadMinAmazonPrice:  0,
  uploadMaxAmazonPrice:  150,
  uploadPrimeOnly:       false,
  uploadSoldWithinDays:  7,
  uploadSourceMarket:    "US",
  uploadEbaySite:        "EBAY_US",
  uploadProfitMarginPct: 30,
  uploadQuantity:        1,
  uploadAutoPublish:     true,
  ebayIntlFeePct:        1.55,
  ebayFxFeePct:          3.0,
  crossExtraPct:         0,
  crossExtraFixed:       0,
  ebayStripBrand:        false,
  ebayPhotosInDescription: false,
};
