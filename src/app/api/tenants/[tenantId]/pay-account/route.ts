import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { savePayAccount } from "@/lib/pay-account";

type Ctx = { params: Promise<{ tenantId: string }> };

// Tahsilat hesabı (IBAN) yalnızca sahip tarafından değiştirilir.
export async function PUT(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_profile");
    return Response.json(await savePayAccount(db, tenantId, await readJson(req), userId));
  });
}
