import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { scopeFor } from "@/lib/scope";
import { deleteContract, updateContract } from "@/lib/contracts";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

// Sözleşme metnini, başlığını ve durumunu (taslak, imzalandı, iptal) günceller.
export async function PUT(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    await updateContract(db, tenantId, id, await readJson(req), userId, await scopeFor(db, tenantId, userId, role));
    return Response.json({ ok: true });
  });
}

export async function DELETE(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    await deleteContract(db, tenantId, id, userId, await scopeFor(db, tenantId, userId, role));
    return Response.json({ ok: true });
  });
}
