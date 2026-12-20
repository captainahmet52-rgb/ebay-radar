-- Prime Deposu / Normal Depo ayrımı: tek tablo, nullable bayrak (null = henüz kontrol edilmedi).
ALTER TABLE "DepotProduct" ADD COLUMN "isPrime" BOOLEAN;

-- Ülke bazlı depo: aynı ASIN US/UK/DE'de AYRI satır olabilir (satır silinmez, yalnız tekillik anahtarı değişir).
DROP INDEX "DepotProduct_asin_key";
CREATE UNIQUE INDEX "DepotProduct_asin_amazonMarket_key" ON "DepotProduct"("asin", "amazonMarket");

-- 1) Product'tan YALNIZ true taşı (ASIN + pazar). Product.isPrime=false güvenilmez (oturumsuz Chrome
--    Prime rozeti göstermez) ve 2 gün kargo sözünü belirler; false depoya yazılmaz.
UPDATE "DepotProduct" d
SET "isPrime" = true
FROM "Product" p
WHERE p."asin" = d."asin" AND p."amazonMarket" = d."amazonMarket" AND p."isPrime" = true;

-- 2) Hâlâ NULL olanlar için biten ürün taramalarından (buy-box var, sayfa geçerli) doldur.
--    Kural (src/lib/scanner/requests.ts primeFromProductResult ile aynı): prime true VEYA ships_from_amazon true.
--    result NULL / nesne olmayan JSON ise jsonb_typeof koşulu satırı eler; ->> hata vermez.
UPDATE "DepotProduct" d
SET "isPrime" = (
  (jsonb_typeof(s."result"->'prime') = 'boolean' AND s."result"->>'prime' = 'true')
  OR (jsonb_typeof(s."result"->'ships_from_amazon') = 'boolean' AND s."result"->>'ships_from_amazon' = 'true')
)
FROM "ScanRequest" s
WHERE d."isPrime" IS NULL
  AND s."kind" = 'product' AND s."status" = 'done'
  AND s."market" = d."amazonMarket" AND s."value" = d."asin"
  AND jsonb_typeof(s."result") = 'object'
  AND s."result"->>'buybox_present' = 'true'
  AND COALESCE(s."result"->>'page_ok', '') <> 'false'
  AND COALESCE(s."result"->>'notFound', '') <> 'true'
  AND (
    jsonb_typeof(s."result"->'prime') = 'boolean'
    OR (jsonb_typeof(s."result"->'ships_from_amazon') = 'boolean' AND s."result"->>'ships_from_amazon' = 'true')
  );

-- Yükleme adayı seçimi + admin sekme sayımları: status + isPrime süzgeci.
CREATE INDEX "DepotProduct_status_isPrime_idx" ON "DepotProduct"("status", "isPrime");
