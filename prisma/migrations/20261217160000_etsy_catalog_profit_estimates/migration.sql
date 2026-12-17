ALTER TABLE "EtsyCatalogPrice"
  ADD COLUMN "costUsd" DOUBLE PRECISION,
  ADD COLUMN "shippingUsd" DOUBLE PRECISION;

-- Prices accepted for the ten named 3D products. Other products stay unpriced.
UPDATE "EtsyCatalogPrice" AS catalog
SET "priceUsd" = seed.price_usd,
    "costUsd" = seed.cost_usd,
    "shippingUsd" = seed.shipping_usd,
    "active" = true
FROM (VALUES
  ('Kalemlik', 34.90, 6.00, 15.00),
  ('3D 4''lü bardak altlığı', 25.00, 4.00, 10.00),
  ('Figür', 50.00, 10.00, 11.00),
  ('3D anahtarlık', 24.90, 4.00, 10.00),
  ('3D Telefon Standı', 25.00, 5.00, 10.00),
  ('3D şekerlik', 60.00, 15.00, 9.00),
  ('3D Sabunluk', 21.90, 2.50, 9.00),
  ('3D çanta', 90.00, 25.00, 10.00),
  ('Kulaklık standı', 25.00, 5.00, 10.00),
  ('Saksı', 24.90, 3.00, 10.00)
) AS seed(name, price_usd, cost_usd, shipping_usd)
WHERE catalog."category" = '3D' AND catalog."subCategory" = seed.name;
