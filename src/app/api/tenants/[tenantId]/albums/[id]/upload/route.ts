import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { prepareUpload } from "@/lib/albums";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

// İmzalı yükleme adresi (15 dk). Tarayıcı dosyayı doğrudan depoya (R2) yükler.
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_customers");
    return Response.json(await prepareUpload(db, tenantId, id, await readJson(req)));
  });
}
