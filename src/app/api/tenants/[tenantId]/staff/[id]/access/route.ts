import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { grantStaffAccess, resetStaffAccess, revokeStaffAccess } from "@/lib/staff-access";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

// Personel panel girişi (yalnızca sahip): oluştur (POST), geçici şifre yenile (PUT), erişimi kaldır (DELETE).
// Geçici şifre yalnızca bu yanıtla bir kez döner; saklanmaz ve günlüğe yazılmaz.
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_members");
    const body = (await readJson(req)) as { email?: unknown } | null;
    return Response.json(await grantStaffAccess(db, tenantId, id, body?.email, userId), { status: 201, headers: { "Cache-Control": "no-store" } });
  });
}

export async function PUT(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_members");
    return Response.json(await resetStaffAccess(db, tenantId, id, userId), { headers: { "Cache-Control": "no-store" } });
  });
}

export async function DELETE(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_members");
    await revokeStaffAccess(db, tenantId, id, userId);
    return Response.json({ ok: true });
  });
}
