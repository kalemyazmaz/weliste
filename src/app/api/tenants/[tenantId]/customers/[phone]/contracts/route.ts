import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { scopeFor } from "@/lib/scope";
import { AppError } from "@/lib/errors";
import { createCustomerContract, listCustomerContracts } from "@/lib/contracts";

type Ctx = { params: Promise<{ tenantId: string; phone: string }> };

// Müşterinin sözleşmeleri.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, phone } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    const items = await listCustomerContracts(db, tenantId, phone, await scopeFor(db, tenantId, userId, role));
    if (!items) throw new AppError(404, "not_found");
    return Response.json({ items });
  });
}

// Şablondan yeni sözleşme: alanlar müşteri, işletme ve randevu bilgileriyle doldurulur.
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, phone } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    const id = await createCustomerContract(db, tenantId, phone, await readJson(req), userId, await scopeFor(db, tenantId, userId, role));
    return Response.json({ ok: true, id }, { status: 201 });
  });
}
