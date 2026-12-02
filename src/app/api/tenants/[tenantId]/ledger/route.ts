import { getDb } from "@/lib/db";
import { readJson, requireMember, route } from "@/lib/http";
import { addLedgerEntry, listLedger, type Donem, type Sekme } from "@/lib/ledger";
import { AppError } from "@/lib/errors";
import { assertFinance } from "@/lib/staff-perms";

type Ctx = { params: Promise<{ tenantId: string }> };

// Kasa listesi ve özet. Sahip ve kasa yetkisi açık personel.
export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    await assertFinance(db, tenantId, userId, role);
    const sp = new URL(req.url).searchParams;
    const view = await listLedger(db, tenantId, {
      sekme: (sp.get("sekme") ?? "tumu") as Sekme,
      donem: (sp.get("donem") ?? "bugun") as Donem,
      category: sp.get("kategori") ?? undefined,
      q: sp.get("q") ?? undefined,
      personelId: sp.get("personel") ?? undefined,
    });
    return Response.json(view);
  });
}

// Manuel gelir veya gider kaydı.
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    const perms = await assertFinance(db, tenantId, userId, role);
    const body = await readJson(req);
    // Personel ödemesi (hakediş) yalnızca sahip tarafından yazılır.
    const items = (body as { items?: Array<{ staffId?: unknown }> })?.items;
    if (!perms.owner && Array.isArray(items) && items.some((i) => i?.staffId)) throw new AppError(403, "forbidden");
    const id = await addLedgerEntry(db, tenantId, body, userId);
    return Response.json({ ok: true, id }, { status: 201 });
  });
}
