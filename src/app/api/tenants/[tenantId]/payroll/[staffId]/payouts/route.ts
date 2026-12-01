import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { readJson, requireMember, route } from "@/lib/http";
import { getModules } from "@/lib/modules";
import { assertCan } from "@/lib/permissions";
import { payStaff } from "@/lib/staff-earnings";

type Ctx = { params: Promise<{ tenantId: string; staffId: string }> };

// Hakediş ödemesi kaydeder; kasaya personel adına gider yazılır (yalnızca sahip).
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, staffId } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "view_ledger");
    if (!(await getModules(db, tenantId)).payroll) throw new AppError(404, "not_found");
    return Response.json({ id: await payStaff(db, tenantId, staffId, await readJson(req), userId) }, { status: 201 });
  });
}
