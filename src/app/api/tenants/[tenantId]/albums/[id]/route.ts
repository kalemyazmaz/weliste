import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { deleteAlbum, getAlbum, prepress, updateAlbum } from "@/lib/albums";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    const album = await getAlbum(db, tenantId, id);
    return Response.json({ album, prepress: prepress(album) });
  });
}

// Başlık, ölçü, cilt, açılımlar veya durum.
export async function PATCH(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    await updateAlbum(db, tenantId, id, await readJson(req), userId);
    return Response.json({ ok: true });
  });
}

// Silme yalnızca sahip; depodaki dosyalar da silinir.
export async function DELETE(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_catalog");
    await deleteAlbum(db, tenantId, id, userId);
    return Response.json({ ok: true });
  });
}
