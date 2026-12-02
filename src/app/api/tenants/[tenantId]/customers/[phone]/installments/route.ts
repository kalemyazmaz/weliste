import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { scopeFor } from "@/lib/scope";
import { AppError } from "@/lib/errors";
import { assertFinance } from "@/lib/staff-perms";
import { getInstallmentPlan, saveInstallmentPlan } from "@/lib/installments";

type Ctx = { params: Promise<{ tenantId: string; phone: string }> };

// Taksit planı: müşteriyi görebilen ekip üyesi okur; sahip ya da kasa yetkili personel düzenler.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, phone } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    const plan = await getInstallmentPlan(db, tenantId, phone, await scopeFor(db, tenantId, userId, role));
    if (!plan) throw new AppError(404, "not_found");
    return Response.json(plan);
  });
}

export async function PUT(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, phone } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    await assertFinance(db, tenantId, userId, role);
    await saveInstallmentPlan(db, tenantId, phone, await readJson(req), userId, await scopeFor(db, tenantId, userId, role));
    return Response.json(await getInstallmentPlan(db, tenantId, phone, await scopeFor(db, tenantId, userId, role)));
  });
}
