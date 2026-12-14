/**
 * Uygulama içi rotalar. robots kuralları ÖNEK eşleşmesi yaptığı için çıplak "/amazon" yazmak
 * /amazon-otomasyonu açılış sayfasını da engellerdi; bu yüzden kesin yol ("$") ve alt yollar ("/")
 * ayrı ayrı yazılır. /amazon, /etsy ve /shopify uygulama (client dashboard) sayfalarıdır.
 */
export const APP_ROUTE_DISALLOW = [
  "/dashboard",
  "/admin",
  "/api",
  "/login",
  "/register",
  "/amazon$",
  "/amazon/",
  "/etsy$",
  "/etsy/",
  "/shopify$",
  "/shopify/",
] as const;
