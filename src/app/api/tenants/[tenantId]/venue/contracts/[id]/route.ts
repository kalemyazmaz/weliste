import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { readJson, route } from "@/lib/http";
import { clientIp } from "@/lib/security";
import {
  cancelVenueContract, completeVenueContract, getVenueContract, refreshVenueContract, reviseVenueContract, sendVenueContract, signAsBusiness,
} from "@/lib/venue-contracts";
import { contractUser } from "../guard";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    await contractUser(db, req, tenantId);
    return Response.json({ item: await getVenueContract(db, tenantId, id) }, { headers: { "cache-control": "no-store" } });
  });
}

// İşlemler: refresh (taslakta verileri yenile), send (imzaya gönder / bağlantıyı yenile), sign (işletme imzası),
// cancel, complete, revise.
export async function PATCH(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId } = await contractUser(db, req, tenantId);
    const b = (await readJson(req)) as Record<string, unknown>;
    switch (b.action) {
      case "refresh": await refreshVenueContract(db, tenantId, id, b, userId); return Response.json({ ok: true });
      case "send": {
        const r = await sendVenueContract(db, tenantId, id, userId);
        const origin = new URL(req.url).origin;
        return Response.json({ ok: true, url: r.token ? `${origin}/imza/${tenantId}/${r.token}` : null, expiresAt: r.expiresAt }, { headers: { "cache-control": "no-store" } });
      }
      case "sign": await signAsBusiness(db, tenantId, id, b, userId, clientIp(req), req.headers.get("user-agent")); return Response.json({ ok: true });
      case "cancel": await cancelVenueContract(db, tenantId, id, b, userId); return Response.json({ ok: true });
      case "complete": await completeVenueContract(db, tenantId, id, userId); return Response.json({ ok: true });
      case "revise": return Response.json({ ok: true, id: await reviseVenueContract(db, tenantId, id, userId) });
      default: throw new AppError(422, "validation", ["action"]);
    }
  });
}
