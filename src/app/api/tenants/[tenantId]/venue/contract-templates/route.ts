import { getDb } from "@/lib/db";
import { readJson, route } from "@/lib/http";
import { createContractTemplate, listContractTemplates } from "@/lib/venue-contracts";
import { contractOwner } from "../contracts/guard";

type Ctx = { params: Promise<{ tenantId: string }> };

export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    await contractOwner(db, req, tenantId, false);
    return Response.json({ items: await listContractTemplates(db, tenantId) }, { headers: { "cache-control": "no-store" } });
  });
}
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId } = await contractOwner(db, req, tenantId, true);
    return Response.json({ ok: true, id: await createContractTemplate(db, tenantId, await readJson(req), userId) }, { status: 201 });
  });
}
