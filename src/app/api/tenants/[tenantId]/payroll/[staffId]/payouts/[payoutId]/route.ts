import { getDb } from "@/lib/db";
import { requireMember, route } from "@/lib/http";
import { assertCan } from "@/lib/permissions";
import { deletePayout } from "@/lib/staff-earnings";

type Ctx = { params: Promise<{ tenantId: string; staffId: string; payoutId: string }> };

export async function DELETE(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, payoutId } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "view_ledger");
    await deletePayout(db, tenantId, payoutId, userId);
    return Response.json({ ok: true });
  });
}
