-- Satıcısı Amazon.com olan ürünler "gönderen" satırı yazılmadığı için Prime değil sayılmıştı (primeFromProductResult ile aynı kural).
UPDATE "DepotProduct" d SET "isPrime" = true
FROM "ScanRequest" s
WHERE d."isPrime" = false
  AND s."kind" = 'product' AND s."status" = 'done' AND s."market" = d."amazonMarket" AND s."value" = d."asin"
  AND s."result"->'buybox_present' = 'true'::jsonb
  AND s."result"->'sold_by_amazon' = 'true'::jsonb
  AND s."result"->'ships_from_amazon' IS DISTINCT FROM 'false'::jsonb
  AND s."result"->'page_ok' IS DISTINCT FROM 'false'::jsonb
  AND s."result"->'notFound' IS DISTINCT FROM 'true'::jsonb;
