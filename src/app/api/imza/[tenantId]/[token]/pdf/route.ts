import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { route } from "@/lib/http";
import { signingPdf } from "@/lib/venue-contracts";
import { pdfResponse } from "@/app/api/tenants/[tenantId]/venue/contracts/guard";

type Ctx = { params: Promise<{ tenantId: string; token: string }> };

// İmza bağlantısı geçerliyken müşteri sözleşmenin PDF'ini indirebilir.
export async function GET(_req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, token } = await ctx.params;
    const r = await signingPdf(getDb(), tenantId, token);
    if (!r) throw new AppError(404, "not_found");
    return pdfResponse(r.bytes, r.name, true);
  });
}
