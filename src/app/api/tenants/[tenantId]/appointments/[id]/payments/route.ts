import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { addAppointmentPayment } from "@/lib/appointments";
import { scopeFor } from "@/lib/scope";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

// Randevuya ödeme (tahsilat) ekler; kasaya gelir olarak yazılır. Üye yalnızca kendi randevusunda.
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_appointments");
    const scope = await scopeFor(db, tenantId, userId, role);
    const result = await addAppointmentPayment(db, tenantId, id, await readJson(req), userId, scope);
    return Response.json({ ok: true, ...result }, { status: 201 });
  });
}
