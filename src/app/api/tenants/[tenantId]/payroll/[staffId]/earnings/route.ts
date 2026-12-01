import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { requireMember, route } from "@/lib/http";
import { getModules } from "@/lib/modules";
import { assertCan } from "@/lib/permissions";
import { currentPeriod, getStaffEarnings } from "@/lib/staff-earnings";

type Ctx = { params: Promise<{ tenantId: string; staffId: string }> };

// Personelin dönem hakedişi (yalnızca sahip). ?period=YYYY-MM, varsayılan bu ay.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, staffId } = await ctx.params;
    const db = getDb();
    const { role } = await requireMember(db, req, tenantId);
    assertCan(role, "view_ledger");
    if (!(await getModules(db, tenantId)).payroll) throw new AppError(404, "not_found");
    const period = new URL(req.url).searchParams.get("period") || currentPeriod();
    return Response.json(await getStaffEarnings(db, tenantId, staffId, period));
  });
}
