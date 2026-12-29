-- İlgilenen alıcıya otomatik indirim teklifi: mağaza sahibi açar, varsayılan kapalı.
ALTER TABLE "EbayAccount" ADD COLUMN "autoOfferEnabled" BOOLEAN NOT NULL DEFAULT false;
