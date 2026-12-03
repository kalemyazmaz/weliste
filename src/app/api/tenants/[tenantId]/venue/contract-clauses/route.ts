import { getDb } from "@/lib/db";
import { readJson, route } from "@/lib/http";
import { clauseLibrary, saveClause } from "@/lib/venue-contracts";
import { contractOwner } from "../contracts/guard";

type Ctx = { params: Promise<{ tenantId: string }> };

// Madde kütüphanesi: işletmenin kendi maddeleri ve hazır maddeler.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    await contractOwner(db, req, tenantId, false);
    return Response.json({ items: await clauseLibrary(db, tenantId) });
  });
}
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId } = await contractOwner(db, req, tenantId, true);
    return Response.json({ ok: true, id: await saveClause(db, tenantId, null, await readJson(req), userId) }, { status: 201 });
  });
}
