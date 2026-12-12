// Popup ayarlarının varsayılanları (içerik script'leri kendi kopyasını taşır).
const DEFAULT_SERVER = "https://leanautomation.pro";
// Eklentinin konuşabileceği sunucular (manifest host_permissions ile aynı olmalı)
const ALLOWED_SERVER_ORIGINS = ["https://leanautomation.pro", "http://localhost:3000"];
const MODE_NAMES = { collector: "ASIN Toplayıcı", product: "Veri Gönderici", stock: "Stok Kontrol" };
const HOLD_MESSAGE = "Amazon doğrulama istedi — RDP'den bağlanıp kendin geç; geçince eklenti kendisi devam eder";

const SETTING_KEYS = ["roundMin", "roundMax", "goMin", "goMax", "scrollMin", "scrollMax", "nextMin", "nextMax",
  "betweenMin", "betweenMax", "restMin", "restMax", "emptyMin", "emptyMax", "maxPages"];
const DEFAULTS = {
  roundMin: 1, roundMax: 4,      // tur başına kelime
  goMin: 3, goMax: 10,           // yazdıktan sonra Go (sn)
  scrollMin: 4, scrollMax: 12,   // kaydırma süresi (sn)
  nextMin: 1, nextMax: 5,        // sonraki sayfa öncesi (sn)
  betweenMin: 10, betweenMax: 30,// aynı turdaki kelimeler arası (sn)
  restMin: 5, restMax: 10,       // turlar arası mola (dk)
  emptyMin: 3, emptyMax: 6,      // sunucuda kelime yoksa tekrar sorma (dk)
  maxPages: 20
};

const P_SETTING_KEYS = ["pOpenMin", "pOpenMax", "pReadMin", "pReadMax", "pBreakEvery", "pBreakMin", "pBreakMax",
  "pBatchRestMin", "pBatchRestMax", "pBatchSize", "pSendSize"];
const P_DEFAULTS = {
  pOpenMin: 20, pOpenMax: 40, pReadMin: 4, pReadMax: 10, pBreakEvery: 10, pBreakMin: 10, pBreakMax: 30,
  pBatchRestMin: 30, pBatchRestMax: 60, pBatchSize: 100, pSendSize: 10
};

// Sunucu tempo ayarı (heartbeat) kullanıcının elle değiştirmediği değerlerin yerine geçer.
// userSet: kullanıcının popup'ta kendi eliyle değiştirdiği ayar anahtarları.
function effectiveSetting(raw, key, defaults) {
  const userSet = raw.userSet || [];
  if (userSet.includes(key) && raw[key] != null && raw[key] !== "") return raw[key];
  const pace = raw.paceSettings || {};
  if (pace[key] != null) return pace[key];
  return defaults[key];
}
