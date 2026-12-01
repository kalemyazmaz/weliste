import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { deliveryOptions, importFromDelivery } from "@/lib/albums";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

// Teslim galerileri (müşteri seçimleri) listesi; teslim modülü kapalıysa available: false.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    const items = await deliveryOptions(db, tenantId, id);
    return Response.json({ available: items !== null, items: items ?? [] });
  });
}

// Seçilen galeriden fotoğrafları albüme aktarır.
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    return Response.json(await importFromDelivery(db, tenantId, id, await readJson(req), userId));
  });
}
