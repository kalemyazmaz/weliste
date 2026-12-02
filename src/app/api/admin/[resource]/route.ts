import { getDb } from "@/lib/db";
import { readJson, readToken, route } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security";
import { requireAdmin } from "@/lib/admin";
import { adminHandler } from "@/lib/admin-api";

type Ctx = { params: Promise<{ resource: string }> };

// Yönetim: kayıt oluşturma (ödeme, kampanya, duyuru, sayfa). Her işlem yönetici kaydına yazılır.
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    assertSameOrigin(req);
    const db = getDb();
    const admin = await requireAdmin(db, readToken(req));
    const { resource } = await ctx.params;
    const out = await (adminHandler(resource, "create") as (d: typeof db, a: typeof admin, b: unknown) => Promise<unknown>)(db, admin, await readJson(req));
    return Response.json(out ?? { ok: true }, { status: 201 });
  });
}
