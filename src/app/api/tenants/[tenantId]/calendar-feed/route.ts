import { getDb } from "@/lib/db";
import { requireMember, route } from "@/lib/http";
import { deleteFeed, getFeed, rotateFeed } from "@/lib/calendar-feed";

type Ctx = { params: Promise<{ tenantId: string }> };

// Oturumdaki kullanıcının kendi takvim bağlantısı. Her üye yalnızca kendisininkini görür ve değiştirir.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId } = await requireMember(db, req, tenantId);
    return Response.json({ feed: await getFeed(db, tenantId, userId) });
  });
}

// Bağlantı oluşturur ya da yeniler; eski bağlantı hemen geçersiz olur.
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId } = await requireMember(db, req, tenantId);
    return Response.json({ feed: await rotateFeed(db, tenantId, userId, userId) }, { status: 201 });
  });
}

export async function DELETE(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId } = await requireMember(db, req, tenantId);
    await deleteFeed(db, tenantId, userId, userId);
    return Response.json({ ok: true });
  });
}
