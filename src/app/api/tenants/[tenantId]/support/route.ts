import { getDb } from "@/lib/db";
import { readJson, requireMember, route } from "@/lib/http";
import { createTicket, listTenantTickets } from "@/lib/support";

type Ctx = { params: Promise<{ tenantId: string }> };

// Destek talepleri: ekip üyeleri listeler ve yeni talep açar.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    await requireMember(db, req, tenantId);
    return Response.json({ items: await listTenantTickets(db, tenantId) });
  });
}

export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const m = await requireMember(db, req, tenantId);
    return Response.json({ id: await createTicket(db, tenantId, { id: m.userId, email: m.email }, await readJson(req)) }, { status: 201 });
  });
}
