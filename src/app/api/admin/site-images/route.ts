import { getDb } from "@/lib/db";
import { readJson, readToken, route } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security";
import { requireAdmin } from "@/lib/admin";
import { saveSiteImage } from "@/lib/site-images";

// Ön yüz düzenleyici: site görseli yükleme (yalnız yönetici).
export async function POST(req: Request) {
  return route(async () => {
    assertSameOrigin(req);
    const db = getDb();
    const admin = await requireAdmin(db, readToken(req));
    return Response.json(await saveSiteImage(db, admin, await readJson(req)), { status: 201 });
  });
}
