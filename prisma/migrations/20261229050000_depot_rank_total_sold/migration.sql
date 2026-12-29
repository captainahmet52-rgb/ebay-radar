-- depotRankScore ile aynı kural: tam kısım = son 30 gün satışı; kesir = toplam satış, sonra son satış tarihi.
UPDATE "DepotProduct"
SET "rankScore" = GREATEST(1, FLOOR("rankScore"))
  + 0.99 * "soldCount" / ("soldCount" + 20.0)
  + COALESCE(EXTRACT(EPOCH FROM "lastSoldAt") * 1000, 0) / 1e15
WHERE "rankScore" > 0 AND "soldCount" > 0;
