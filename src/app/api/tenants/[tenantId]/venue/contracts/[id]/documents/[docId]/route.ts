import { getDb } from "@/lib/db";
import { route } from "@/lib/http";
import { contractDocument } from "@/lib/venue-contracts";
import { contractUser, pdfResponse } from "../../../guard";

type Ctx = { params: Promise<{ tenantId: string; id: string; docId: string }> };

export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id, docId } = await ctx.params;
    const db = getDb();
    await contractUser(db, req, tenantId);
    const d = await contractDocument(db, tenantId, id, docId);
    return pdfResponse(d.bytes, d.name, new URL(req.url).searchParams.get("indir") === "1", d.mime);
  });
}
