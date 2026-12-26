import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { id: string; userId: string; name: string; normalized: string };
type Key = { userId_normalized: { userId: string; normalized: string } };
let rows: Row[] = [];
const find = (k: Key) => rows.find((r) => r.userId === k.userId_normalized.userId && r.normalized === k.userId_normalized.normalized) ?? null;
vi.mock("@/lib/prisma", () => ({ prisma: { userBlockedBrand: {
  findUnique: async ({ where }: { where: Key }) => find(where),
  count: async ({ where }: { where: { userId: string } }) => rows.filter((r) => r.userId === where.userId).length,
  upsert: async ({ where, create }: { where: Key; create: Omit<Row, "id"> }) => {
    const row = find(where) ?? { id: `b${rows.length + 1}`, ...create };
    if (!rows.includes(row)) rows.push(row);
    return { id: row.id, name: row.name };
  },
  deleteMany: async ({ where }: { where: { id: string; userId: string } }) => {
    const before = rows.length;
    rows = rows.filter((r) => !(r.id === where.id && r.userId === where.userId));
    return { count: before - rows.length };
  },
} } }));
vi.mock("@/lib/api-helpers", () => ({ requireAuth: (handler: (req: unknown, ctx: unknown) => unknown) => (req: unknown, ctx: unknown) => handler(req, ctx) }));
import { POST } from "@/app/api/blocked-brands/route";
import { DELETE } from "@/app/api/blocked-brands/[id]/route";

const post = (name: string) => POST(new Request("http://local", { method: "POST", body: JSON.stringify({ name }) }) as never, { userId: "u1" } as never);
const del = (id: string) => DELETE(new Request("http://local", { method: "DELETE" }) as never, { userId: "u1", params: Promise.resolve({ id }) } as never);
const fill = (n: number) => { rows = Array.from({ length: n }, (_, i) => ({ id: `x${i}`, userId: "u1", name: `M${i}`, normalized: `m${i}` })); };

beforeEach(() => { rows = []; });

describe("blocked-brands", () => {
  it("adı kırpar ve normalize ederek ekler", async () => { expect((await post("  Café-Brand  ")).status).toBe(200); expect(rows[0]).toMatchObject({ userId: "u1", name: "Café-Brand", normalized: "cafe brand" }); });
  it("aynı markayı tekrar eklemek hata değil, var olanı döner", async () => { await post("Nike"); const res = await post("NIKE"); expect(res.status).toBe(200); expect((await res.json()).data).toEqual({ id: "b1", name: "Nike" }); expect(rows).toHaveLength(1); });
  it.each(["a", "!!", "a!", "ab\u0007c", "x".repeat(61)])("geçersiz ad %j 400", async (name) => { const res = await post(name); expect(res.status).toBe(400); expect(rows).toHaveLength(0); });
  it("200 sınırında yeni marka 400, var olan 200", async () => { fill(200); expect((await post("Yeni Marka")).status).toBe(400); expect(rows).toHaveLength(200); expect((await post("M0")).status).toBe(200); });
  it("başkasının kaydını silmez, 404", async () => { rows = [{ id: "b9", userId: "u2", name: "Nike", normalized: "nike" }]; expect((await del("b9")).status).toBe(404); expect(rows).toHaveLength(1); });
  it("kendi kaydını siler", async () => { await post("Nike"); expect((await del("b1")).status).toBe(200); expect(rows).toHaveLength(0); });
});
