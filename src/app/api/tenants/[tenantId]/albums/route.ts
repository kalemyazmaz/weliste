import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { createAlbum, listAlbums } from "@/lib/albums";

type Ctx = { params: Promise<{ tenantId: string }> };

// Albümler: ekip üyeleri listeler ve oluşturur.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    return Response.json({ items: await listAlbums(db, tenantId) });
  });
}

export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    return Response.json({ id: await createAlbum(db, tenantId, await readJson(req), userId) }, { status: 201 });
  });
}
