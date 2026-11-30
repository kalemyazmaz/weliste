import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { scopeFor } from "@/lib/scope";
import { collectPayment } from "@/lib/customer-account";

type Ctx = { params: Promise<{ tenantId: string; phone: string }> };

// Tahsilat: açık bakiyeye en eskiden başlayarak uygulanır ve kasaya gelir olarak yazılır.
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, phone } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    const result = await collectPayment(db, tenantId, phone, await readJson(req), userId, await scopeFor(db, tenantId, userId, role));
    return Response.json({ ok: true, ...result }, { status: 201 });
  });
}
