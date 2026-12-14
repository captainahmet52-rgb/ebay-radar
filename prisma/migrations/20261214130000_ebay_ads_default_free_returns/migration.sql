-- Yeni mağazalar için Promoted Listings varsayılanı: AÇIK + %5.
-- YALNIZ varsayılan değişir (ALTER DEFAULT); mevcut satırlar OLDUĞU GİBİ kalır.
ALTER TABLE "EbayAccount" ALTER COLUMN "adsEnabled" SET DEFAULT true,
ALTER COLUMN "adRatePct" SET DEFAULT 5;

-- AlterTable: Lean iade politikası sürüm işareti (ücretsiz iade güncellemesi bir kez uygulanır)
ALTER TABLE "EbayAccount" ADD COLUMN     "returnPolicyVersion" INTEGER NOT NULL DEFAULT 0;
