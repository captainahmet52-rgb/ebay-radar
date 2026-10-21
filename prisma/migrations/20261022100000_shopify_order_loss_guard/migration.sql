-- Otomatik siparişte zarar koruması: zararına sipariş satıcı onaylamadan verilmez.
-- Onay tutara bağlı (onaylanan zarardan belirgin büyük zarar → yeniden sorulur).
-- Yeni autoFulfillStatus değeri "loss_review" mevcut TEXT kolonunda.

ALTER TABLE "ShopifyOrder" ADD COLUMN "autoFulfillLossUsd" DOUBLE PRECISION;
ALTER TABLE "ShopifyOrder" ADD COLUMN "autoFulfillApprovedLossUsd" DOUBLE PRECISION;
