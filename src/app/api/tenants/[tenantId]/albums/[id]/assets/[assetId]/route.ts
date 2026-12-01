import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { requireMember, route } from "@/lib/http";
import { deleteAsset } from "@/lib/albums";

type Ctx = { params: Promise<{ tenantId: string; id: string; assetId: string }> };

export async function DELETE(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id, assetId } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    await deleteAsset(db, tenantId, id, assetId, userId);
    return Response.json({ ok: true });
  });
}
