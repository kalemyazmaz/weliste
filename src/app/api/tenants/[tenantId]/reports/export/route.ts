import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { requireMember, route } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { getReport, getReportRows, parsePeriod } from "@/lib/reports";
import { buildReportWorkbook } from "@/lib/excel";

type Ctx = { params: Promise<{ tenantId: string }> };

// Seçilen dönemin raporu Excel (.xlsx) olarak: özet, randevular, personel, müşteriler, gelir-gider, kategoriler. Yalnızca sahip.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { role } = await requireMember(db, req, tenantId);
    assertCan(role, "view_ledger");
    const sp = new URL(req.url).searchParams;
    const period = parsePeriod(sp.get("donem"), sp.get("bas"), sp.get("bit"));
    const [tenant, report, rows] = await Promise.all([getTenant(db, tenantId), getReport(db, tenantId, period), getReportRows(db, tenantId, period)]);
    const buf = await buildReportWorkbook(tenant?.name ?? "İşletme", report, rows);
    const name = `weliste-rapor-${period.from}_${period.lastDay}.xlsx`;
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
