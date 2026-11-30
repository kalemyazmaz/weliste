import { assertCan } from "@/lib/permissions";
import { getDb } from "@/lib/db";
import { readJson, requireMember, route } from "@/lib/http";
import { setPublished } from "@/lib/workspace";

type Ctx = { params: Promise<{ tenantId: string }> };

// Profili yayına alır veya yayından kaldırır. Yalnızca sahip.
export async function PUT(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_profile");
    const published = await setPublished(db, tenantId, await readJson(req), userId);
    return Response.json({ ok: true, published });
  });
}
