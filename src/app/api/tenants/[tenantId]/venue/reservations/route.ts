import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { saveReservation } from "@/lib/venue-booking";

type Ctx = { params: Promise<{ tenantId: string }> };

// Yeni rezervasyon / teklif (fiyat sunucuda hesaplanır).
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_appointments");
    const id = await saveReservation(db, tenantId, null, await readJson(req), userId);
    return Response.json({ ok: true, id }, { status: 201 });
  });
}
