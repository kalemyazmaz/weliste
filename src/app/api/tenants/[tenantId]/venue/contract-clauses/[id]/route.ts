import { getDb } from "@/lib/db";
import { readJson, route } from "@/lib/http";
import { deleteClause, saveClause } from "@/lib/venue-contracts";
import { contractOwner } from "../../contracts/guard";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

export async function PUT(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId } = await contractOwner(db, req, tenantId, true);
    await saveClause(db, tenantId, id, await readJson(req), userId);
    return Response.json({ ok: true });
  });
}
export async function DELETE(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId } = await contractOwner(db, req, tenantId, true);
    await deleteClause(db, tenantId, id, userId);
    return Response.json({ ok: true });
  });
}
