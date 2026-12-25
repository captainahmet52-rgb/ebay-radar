// Eklenti ürünü alıp sonuç bildirmeden kapanırsa satır "processing"te kalır. Eklenti kendi zaman aşımını
// 20 dakikada uygular (etsy-extension/src/background.ts), bu yüzden 30 dakikadan eskisi yarım kalmıştır.
export const ETSY_UPLOAD_STALE_MS = 30 * 60 * 1000;

// Otomatik tekrar YOK: eklenti susmadan önce ilanı açmış olabilir (çift ilan riski).
export const ETSY_UPLOAD_STALE_MESSAGE =
  "Yükleme yarıda kaldı; Etsy'de ilan oluşmuş mu kontrol et, yoksa tekrar dene";

export function isUploadInFlight(uploadStatus: string | null): boolean {
  return uploadStatus === "processing" || uploadStatus === "uploading";
}

export function isUploadStale(uploadStatus: string | null, updatedAt: Date | string): boolean {
  return isUploadInFlight(uploadStatus) && Date.now() - new Date(updatedAt).getTime() >= ETSY_UPLOAD_STALE_MS;
}
