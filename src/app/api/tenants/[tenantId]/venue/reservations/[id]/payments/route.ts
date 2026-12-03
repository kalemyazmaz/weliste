import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { addReservationPayment } from "@/lib/venue-booking";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_appointments");
    const body = (await readJson(req)) as Record<string, unknown>;
    return Response.json({ ok: true, ...(await addReservationPayment(db, tenantId, id, body.payment ?? body, userId)) }, { status: 201 });
  });
}
