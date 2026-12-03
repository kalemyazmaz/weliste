import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { getReservation, saveReservation, setReservationStage } from "@/lib/venue-booking";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    await requireMember(db, req, tenantId);
    return Response.json({ item: await getReservation(db, tenantId, id) }, { headers: { "cache-control": "no-store" } });
  });
}

// Rezervasyonun tamamını kaydeder (bilgiler, paket, menü, özel kalemler, indirim, ödeme seçeneği, kapora).
export async function PUT(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_appointments");
    await saveReservation(db, tenantId, id, await readJson(req), userId);
    return Response.json({ ok: true });
  });
}

// Aşama (teklif / ön rezervasyon / kesin / tamamlandı) ya da iptal.
export async function PATCH(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "manage_appointments");
    await setReservationStage(db, tenantId, id, await readJson(req), userId);
    return Response.json({ ok: true });
  });
}
