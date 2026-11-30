import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { listTemplates, saveTemplate } from "@/lib/contracts";

type Ctx = { params: Promise<{ tenantId: string }> };

// Sözleşme şablonları: tüm üyeler listeler (sözleşme oluşturmak için), yalnızca sahip ekler.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    return Response.json({ items: await listTemplates(db, tenantId) });
  });
}

export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_catalog");
    const id = await saveTemplate(db, tenantId, null, await readJson(req), userId);
    return Response.json({ ok: true, id }, { status: 201 });
  });
}
