ALTER TABLE "EtsyCatalogPrice" ALTER COLUMN "active" SET DEFAULT false;

UPDATE "EtsyCatalogPrice"
SET "active" = (COALESCE("priceTry", 0) > 0 OR COALESCE("priceUsd", 0) > 0);

UPDATE "EtsyStore" AS store
SET "automationActive" = false, "nextRunAt" = NULL
WHERE store."automationActive" = true
  AND NOT EXISTS (
    SELECT 1 FROM "EtsyCatalogPrice" AS price
    WHERE price."category" = store."category"
      AND price."subCategory" = store."subCategory"
      AND price."active" = true
      AND ((store."currency" = 'TRY' AND price."priceTry" > 0)
        OR (store."currency" = 'USD' AND price."priceUsd" > 0))
  );
