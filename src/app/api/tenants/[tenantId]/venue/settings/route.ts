import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { getVenueSettings, saveVenueSettings } from "@/lib/venue-booking";

type Ctx = { params: Promise<{ tenantId: string }> };

// Ödeme seçenekleri: peşin indirim oranı ve kaporalıda ön ödeme oranı.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    await requireMember(db, req, tenantId);
    return Response.json({ item: await getVenueSettings(db, tenantId) });
  });
}

export async function PUT(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_catalog");
    return Response.json({ ok: true, item: await saveVenueSettings(db, tenantId, await readJson(req), userId) });
  });
}
