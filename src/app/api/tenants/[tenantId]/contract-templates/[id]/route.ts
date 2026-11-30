import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { deleteTemplate, saveTemplate } from "@/lib/contracts";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

// Şablon düzenleme ve silme: yalnızca sahip. Silinen şablondan oluşturulmuş sözleşmeler korunur.
export async function PUT(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_catalog");
    await saveTemplate(db, tenantId, id, await readJson(req), userId);
    return Response.json({ ok: true });
  });
}

export async function DELETE(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_catalog");
    await deleteTemplate(db, tenantId, id, userId);
    return Response.json({ ok: true });
  });
}
