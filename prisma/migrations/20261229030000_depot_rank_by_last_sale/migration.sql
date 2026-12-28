-- depotRankScore ile aynı kural: tam kısım = son 30 gün satışı, kesir = son satış tarihi (eskiden kâr payıydı).
UPDATE "DepotProduct"
SET "rankScore" = GREATEST(1, FLOOR("rankScore")) + COALESCE(EXTRACT(EPOCH FROM "lastSoldAt") * 1000, 0) / 1e13
WHERE "rankScore" > 0;
