import { getDb } from "@/lib/db";
import { readJson, readToken, route } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security";
import { requireAdmin, setAdminUserFlags } from "@/lib/admin";
import { adminUpdateUser } from "@/lib/admin-accounts";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  return route(async () => {
    assertSameOrigin(req);
    const db = getDb();
    const admin = await requireAdmin(db, readToken(req));
    const { id } = await ctx.params;
    const body = (await readJson(req)) as Record<string, unknown> | null;
    // kind verilirse hesap düzenleme (e-posta, geçici şifre, işletme üyeliği); yoksa yönetici/devre dışı bayrakları.
    if (body && typeof body.kind === "string") return Response.json({ ok: true, ...(await adminUpdateUser(db, admin, id, body)) });
    await setAdminUserFlags(db, admin.id, id, body, admin);
    return Response.json({ ok: true });
  });
}
