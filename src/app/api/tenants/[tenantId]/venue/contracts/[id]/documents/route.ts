import { getDb } from "@/lib/db";
import { readJson, route } from "@/lib/http";
import { uploadWetScan } from "@/lib/venue-contracts";
import { contractUser } from "../../guard";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

// Islak imzalı, taranmış belge (PDF / JPEG / PNG, en fazla 3 MB).
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId } = await contractUser(db, req, tenantId);
    await uploadWetScan(db, tenantId, id, await readJson(req), userId);
    return Response.json({ ok: true }, { status: 201 });
  });
}
