import { getDb } from "@/lib/db";
import { readJson, requireMember, route } from "@/lib/http";
import { getTenantTicket, tenantReply } from "@/lib/support";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    await requireMember(db, req, tenantId);
    return Response.json(await getTenantTicket(db, tenantId, id));
  });
}

// Yanıt yaz ya da talebi kapat ({ close: true }).
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const m = await requireMember(db, req, tenantId);
    await tenantReply(db, tenantId, { email: m.email }, id, await readJson(req));
    return Response.json({ ok: true });
  });
}
