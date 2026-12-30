-- Alıcının gördüğü mağaza adı; mevcut satırlar boş kalır, günlük limit yenilemesi doldurur.
ALTER TABLE "EbayAccount" ADD COLUMN "ebayUsername" TEXT;
