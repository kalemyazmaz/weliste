import { getDb } from "@/lib/db";
import { readJson, route } from "@/lib/http";
import { templatePreviewPdf } from "@/lib/venue-contracts";
import { contractOwner, pdfResponse } from "../../contracts/guard";

type Ctx = { params: Promise<{ tenantId: string }> };

// Düzenlenen şablonun örnek verilerle PDF önizlemesi.
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    await contractOwner(db, req, tenantId, true);
    return pdfResponse(await templatePreviewPdf(db, tenantId, await readJson(req)), "sablon-onizleme.pdf", false);
  });
}
