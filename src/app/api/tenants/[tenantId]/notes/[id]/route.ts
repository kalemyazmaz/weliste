import { getDb } from "@/lib/db";
import { readJson, requireMember, route } from "@/lib/http";
import { deleteNote, setNoteDone } from "@/lib/studio-notes";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

// Notu tamamlandı / açık olarak işaretler.
export async function PATCH(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId } = await requireMember(db, req, tenantId);
    await setNoteDone(db, tenantId, id, await readJson(req), userId);
    return Response.json({ ok: true });
  });
}

export async function DELETE(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId } = await requireMember(db, req, tenantId);
    await deleteNote(db, tenantId, id, userId);
    return Response.json({ ok: true });
  });
}
