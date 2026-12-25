-- Hesap silinirken her ilan için sipariş tablosu baştan sona taranmasın.
CREATE INDEX "Order_listingId_idx" ON "Order"("listingId");
CREATE INDEX "AmazonOrder_listingId_idx" ON "AmazonOrder"("listingId");
