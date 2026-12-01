import { getDb } from "@/lib/db";
import { readJson, route } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security";
import { clientDecision } from "@/lib/albums";

type Ctx = { params: Promise<{ tenantId: string; token: string }> };

// Müşterinin albüm kararı: onay veya değişiklik isteği (notla). Oturum gerekmez; paylaşım anahtarı yetki yerine geçer.
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    assertSameOrigin(req);
    const { tenantId, token } = await ctx.params;
    const decision = await clientDecision(getDb(), tenantId, token, await readJson(req));
    return Response.json({ ok: true, decision });
  });
}
