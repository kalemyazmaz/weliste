import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { confirmUpload } from "@/lib/albums";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

// Yükleme tamamlandıktan sonra dosya kaydı (depoda varlığı ve boyutu doğrulanır).
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    return Response.json({ id: await confirmUpload(db, tenantId, id, await readJson(req), userId) }, { status: 201 });
  });
}
