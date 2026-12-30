import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { order: { findMany: m.findMany }, user: { findUnique: vi.fn().mockResolvedValue(null) } } }));
vi.mock("@/lib/extension-auth", () => ({ authenticateExtension: vi.fn().mockResolvedValue("u1") }));

import { GET } from "@/app/api/extension/orders/route";

it.each(["brightness_home", null])("hediye notu adı alıcının gördüğü ad, iç kimlik asla dönmez (%s)", async (ebayUsername) => {
  m.findMany.mockResolvedValueOnce([
    { id: "o1", listing: { variantAspects: null, product: {}, ebayAccount: { marketplace: "EBAY_US", ebayUserId: "i-kimlik", ebayUsername } } },
  ]);
  const body = await (await GET({} as never)).json();
  expect(body.data[0].store).toBe(ebayUsername);
  expect(JSON.stringify(body)).not.toContain("i-kimlik");
});
