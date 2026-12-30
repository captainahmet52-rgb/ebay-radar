// Commerce Identity API'si diğer eBay REST API'lerinden farklı olarak "apiz"
// gateway'inde yaşıyor — "api.ebay.com/commerce/identity/..." hep 404 döner.
// (apiz.ebay.com / apiz.sandbox.ebay.com curl ile doğrulandı, 2026-07-21.)
export function getIdentityUserUrl(): string {
  const base = process.env.EBAY_SANDBOX === "true" ? "https://apiz.sandbox.ebay.com" : "https://apiz.ebay.com";
  return `${base}/commerce/identity/v1/user/`;
}

/** Alıcının gördüğü mağaza adı (ör. brightness_home). userId ise değişmez iç kimliktir, alıcıya gösterilmez. */
export async function fetchEbayUsername(accessToken: string): Promise<string | null> {
  const res = await fetch(getIdentityUserUrl(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`eBay Identity API hatası: ${res.status}`);
  const data = (await res.json()) as { username?: string };
  return data.username?.trim() || null;
}
