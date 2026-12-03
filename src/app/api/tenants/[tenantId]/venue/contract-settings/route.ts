import { getDb } from "@/lib/db";
import { readJson, route } from "@/lib/http";
import { getContractSettings, saveContractSettings } from "@/lib/venue-contracts";
import { contractOwner } from "../contracts/guard";

type Ctx = { params: Promise<{ tenantId: string }> };

export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    await contractOwner(db, req, tenantId, false);
    return Response.json({ item: await getContractSettings(db, tenantId) });
  });
}
export async function PUT(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId } = await contractOwner(db, req, tenantId, true);
    return Response.json({ ok: true, item: await saveContractSettings(db, tenantId, await readJson(req), userId) });
  });
}
