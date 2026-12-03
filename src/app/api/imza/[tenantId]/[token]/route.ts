import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { readJson, route } from "@/lib/http";
import { assertNotLocked, assertSameOrigin, clientIp, ipKeys, recordFailure } from "@/lib/security";
import { getForSigning, signAsCustomer } from "@/lib/venue-contracts";

type Ctx = { params: Promise<{ tenantId: string; token: string }> };

// Müşterinin imza bağlantısı (oturumsuz). Bağlantı süreli ve tahmin edilemezdir; geçersiz denemeler IP başına sınırlanır.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, token } = await ctx.params;
    const db = getDb();
    const keys = ipKeys("sign-ip", clientIp(req));
    await assertNotLocked(db, keys);
    const d = await getForSigning(db, tenantId, token);
    if (!d) { await recordFailure(db, keys); throw new AppError(404, "not_found"); }
    return Response.json({ item: d }, { headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
  });
}

export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    assertSameOrigin(req);
    const { tenantId, token } = await ctx.params;
    const db = getDb();
    const ip = clientIp(req);
    const keys = ipKeys("sign-ip", ip);
    await assertNotLocked(db, keys);
    try {
      await signAsCustomer(db, tenantId, token, await readJson(req), ip, req.headers.get("user-agent"));
    } catch (e) {
      if (e instanceof AppError && e.status === 404) await recordFailure(db, keys);
      throw e;
    }
    return Response.json({ ok: true });
  });
}
