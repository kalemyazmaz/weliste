import { getDb } from "@/lib/db";
import { readJson, route } from "@/lib/http";
import { createVenueContract, listVenueContracts } from "@/lib/venue-contracts";
import { contractUser } from "./guard";

type Ctx = { params: Promise<{ tenantId: string }> };

export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    await contractUser(db, req, tenantId);
    const sp = new URL(req.url).searchParams;
    const f = { from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined, q: sp.get("q") ?? undefined, eventType: sp.get("tur") ?? undefined, sign: sp.get("imza") ?? undefined, status: sp.get("durum") ?? undefined, reservationId: sp.get("rezervasyon") ?? undefined };
    return Response.json({ items: await listVenueContracts(db, tenantId, f) }, { headers: { "cache-control": "no-store" } });
  });
}

// Rezervasyondan sözleşme (müşteri ve rezervasyon yeniden oluşturulmaz).
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId } = await contractUser(db, req, tenantId);
    return Response.json({ ok: true, id: await createVenueContract(db, tenantId, await readJson(req), userId) }, { status: 201 });
  });
}
