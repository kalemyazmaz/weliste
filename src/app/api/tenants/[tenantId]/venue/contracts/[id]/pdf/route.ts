import { getDb } from "@/lib/db";
import { route } from "@/lib/http";
import { contractPdfFor, getVenueContract } from "@/lib/venue-contracts";
import { contractUser, pdfResponse } from "../../guard";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

// Yetkili üyeye PDF (imzalıysa saklanan imzalı belge). Herkese açık adres yoktur.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    await contractUser(db, req, tenantId);
    await getVenueContract(db, tenantId, id); // modül ve kayıt kontrolü
    const { bytes, name } = await contractPdfFor(db, tenantId, id);
    return pdfResponse(bytes, name, new URL(req.url).searchParams.get("indir") === "1");
  });
}
