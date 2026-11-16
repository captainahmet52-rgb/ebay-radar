// Mağaza kurulum içeriğini Shopify'a yazar (Admin GraphQL):
//   politikalar → shopPolicyUpdate (write_legal_policies)
//   sayfalar    → handle'a göre varsa pageUpdate, yoksa pageCreate (write_online_store_pages)
// Tekrar çalıştırılabilir: aynı handle'lı sayfa ikinci kez oluşturulmaz.
// Bir adım düşerse diğerleri denenmeye devam eder; sonuç adım adım döner.
import { shopifyGraphql } from "./client";
import type { StoreSetupContent } from "./store-setup";

interface UserError {
  field?: string[] | null;
  message: string;
}

export interface ApplyStepResult {
  step: string;
  ok: boolean;
  error?: string;
}

function errorsToMessage(errors: UserError[] | null | undefined): string | null {
  return errors && errors.length > 0 ? errors.map((e) => e.message).join("; ").slice(0, 200) : null;
}

async function updatePolicy(shopDomain: string, token: string, type: string, body: string): Promise<void> {
  const data = await shopifyGraphql<{ shopPolicyUpdate: { userErrors: UserError[] } }>(
    shopDomain,
    token,
    `mutation($shopPolicy: ShopPolicyInput!) {
      shopPolicyUpdate(shopPolicy: $shopPolicy) { userErrors { field message } }
    }`,
    { shopPolicy: { type, body } }
  );
  const msg = errorsToMessage(data.shopPolicyUpdate.userErrors);
  if (msg) throw new Error(msg);
}

async function findPageIdByHandle(shopDomain: string, token: string, handle: string): Promise<string | null> {
  const data = await shopifyGraphql<{ pages: { nodes: Array<{ id: string; handle: string }> } }>(
    shopDomain,
    token,
    `query($q: String!) { pages(first: 5, query: $q) { nodes { id handle } } }`,
    { q: `handle:${handle}` }
  );
  return data.pages.nodes.find((n) => n.handle === handle)?.id ?? null;
}

async function upsertPage(
  shopDomain: string,
  token: string,
  page: { handle: string; title: string; body: string }
): Promise<void> {
  const existingId = await findPageIdByHandle(shopDomain, token, page.handle);
  if (existingId) {
    const data = await shopifyGraphql<{ pageUpdate: { userErrors: UserError[] } }>(
      shopDomain,
      token,
      `mutation($id: ID!, $page: PageUpdateInput!) {
        pageUpdate(id: $id, page: $page) { userErrors { field message } }
      }`,
      // Yayın durumu korunur (satıcı sayfayı bilerek gizlemiş olabilir)
      { id: existingId, page: { title: page.title, body: page.body } }
    );
    const msg = errorsToMessage(data.pageUpdate.userErrors);
    if (msg) throw new Error(msg);
    return;
  }
  const data = await shopifyGraphql<{ pageCreate: { userErrors: UserError[] } }>(
    shopDomain,
    token,
    `mutation($page: PageCreateInput!) {
      pageCreate(page: $page) { userErrors { field message } }
    }`,
    { page: { title: page.title, handle: page.handle, body: page.body, isPublished: true } }
  );
  const msg = errorsToMessage(data.pageCreate.userErrors);
  if (msg) throw new Error(msg);
}

/**
 * Mağazada üzerine yazılacak mevcut içerik (dolu politikalar + aynı handle'lı sayfalar).
 * Apply'dan önce satıcıya gösterilir — özelleştirilmiş metin habersiz silinmesin.
 */
export async function findExistingContent(
  shopDomain: string,
  token: string,
  content: StoreSetupContent
): Promise<string[]> {
  const data = await shopifyGraphql<{ shop: { shopPolicies: Array<{ type: string; body: string }> } }>(
    shopDomain,
    token,
    `{ shop { shopPolicies { type body } } }`
  );
  const filled = new Set(data.shop.shopPolicies.filter((p) => p.body.trim().length > 0).map((p) => p.type));
  const existing = content.policies.filter((p) => filled.has(p.type)).map((p) => p.title);
  for (const page of content.pages) {
    if (await findPageIdByHandle(shopDomain, token, page.handle)) existing.push(page.title);
  }
  return existing;
}

export async function applyStoreSetup(
  shopDomain: string,
  token: string,
  content: StoreSetupContent
): Promise<ApplyStepResult[]> {
  const results: ApplyStepResult[] = [];
  const run = async (step: string, fn: () => Promise<void>) => {
    try {
      await fn();
      results.push({ step, ok: true });
    } catch (err) {
      results.push({ step, ok: false, error: err instanceof Error ? err.message.slice(0, 200) : String(err) });
    }
  };
  for (const policy of content.policies) {
    await run(policy.title, () => updatePolicy(shopDomain, token, policy.type, policy.body));
  }
  for (const page of content.pages) {
    await run(page.title, () => upsertPage(shopDomain, token, page));
  }
  return results;
}
