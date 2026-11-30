import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { requireMember, route } from "@/lib/http";
import { scopeFor } from "@/lib/scope";
import { AppError } from "@/lib/errors";
import { getCustomerAccount } from "@/lib/customer-account";

type Ctx = { params: Promise<{ tenantId: string; phone: string }> };

// Müşteri hesabı: açık bakiyeler, satışlar ve ödemeler (kapsama göre).
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, phone } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    const account = await getCustomerAccount(db, tenantId, phone, await scopeFor(db, tenantId, userId, role));
    if (!account) throw new AppError(404, "not_found");
    return Response.json(account);
  });
}
