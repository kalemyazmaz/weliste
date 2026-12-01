import { getDb } from "@/lib/db";
import { readJson, requireMember, route } from "@/lib/http";
import { addNote, listNotes } from "@/lib/studio-notes";

type Ctx = { params: Promise<{ tenantId: string }> };

// Stüdyo notları: tüm ekip üyeleri görür ve ekler.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    await requireMember(db, req, tenantId);
    return Response.json({ items: await listNotes(db, tenantId, 50) });
  });
}

export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId } = await requireMember(db, req, tenantId);
    return Response.json({ note: await addNote(db, tenantId, await readJson(req), userId) }, { status: 201 });
  });
}
