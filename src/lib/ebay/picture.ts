import { EbayClient } from "@/lib/ebay/client";

/**
 * Dış adresteki (https) görseli eBay'e (EPS) kopyalar, eBay'deki adresi döner; olmazsa fırlatır.
 * Media API: eski UploadSiteHostedPictures 2026-09-30'da kapandı. İzin: sell.inventory.
 */
export async function uploadPictureFromUrl(accessToken: string, externalUrl: string): Promise<string> {
  const res = await new EbayClient(accessToken).post<{ imageUrl?: string }>(
    "/commerce/media/v1_beta/image/create_image_from_url",
    { imageUrl: externalUrl }
  );
  if (!res?.imageUrl) throw new Error("eBay görsel adresi dönmedi");
  return res.imageUrl;
}
