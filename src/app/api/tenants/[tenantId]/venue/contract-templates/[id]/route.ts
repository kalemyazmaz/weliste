import { getDb } from "@/lib/db";
import { readJson, route } from "@/lib/http";
import { archiveContractTemplate, getContractTemplate, saveContractTemplate } from "@/lib/venue-contracts";
import { contractOwner } from "../../contracts/guard";

type Ctx = { params: Promise<{ tenantId: string; id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    await contractOwner(db, req, tenantId, false);
    return Response.json({ item: await getContractTemplate(db, tenantId, id) }, { headers: { "cache-control": "no-store" } });
  });
}
// Kaydet (taslak) ya da publish: true ile yeni sürüm yayınla; isDefault ile varsayılan yap.
export async function PUT(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId } = await contractOwner(db, req, tenantId, true);
    return Response.json({ ok: true, ...(await saveContractTemplate(db, tenantId, id, await readJson(req), userId)) });
  });
}
// Arşivle / arşivden çıkar. Şablon silinmez; kullanılan sürümler sözleşmelerde kalır.
export async function PATCH(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId, id } = await ctx.params;
    const db = getDb();
    const { userId } = await contractOwner(db, req, tenantId, true);
    const b = (await readJson(req)) as Record<string, unknown>;
    await archiveContractTemplate(db, tenantId, id, b.archived === true, userId);
    return Response.json({ ok: true });
  });
}
