import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { requireMember, route } from "@/lib/http";
import { AppError } from "@/lib/errors";
import { buildTemplate, IMPORT_TYPES, type ImportType } from "@/lib/excel";

type Ctx = { params: Promise<{ tenantId: string }> };

// İçe aktarma için boş Excel şablonu (başlıklar ve örnek satır).
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { role } = await requireMember(db, req, tenantId);
    assertCan(role, "view_ledger");
    const tur = new URL(req.url).searchParams.get("tur") as ImportType;
    if (!IMPORT_TYPES.includes(tur)) throw new AppError(422, "validation", ["tur"]);
    const buf = await buildTemplate(tur);
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="weliste-sablon-${tur}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
