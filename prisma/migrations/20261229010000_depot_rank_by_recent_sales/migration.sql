-- Yükleme sırası artık son 30 gün satışına göre (depotRankScore). Eski kâr x log(satış) puanları yeni
-- ölçekle karışmasın: hepsi "1 satış + kâr payı" olur, gerçek sayı Radar'ın sonraki gönderiminde yazılır.
UPDATE "DepotProduct" SET "rankScore" =
  CASE WHEN "projectedProfit" > 0 AND "soldCount" > 0 THEN 1 + "projectedProfit" / (1 + "projectedProfit") ELSE 0 END;
