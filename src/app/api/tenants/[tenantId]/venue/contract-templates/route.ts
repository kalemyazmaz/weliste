import { getDb } from "@/lib/db";
import { readJson, route } from "@/lib/http";
import { addSampleTemplates, createContractTemplate, listContractTemplates } from "@/lib/venue-contracts";
import { contractOwner } from "../contracts/guard";

type Ctx = { params: Promise<{ tenantId: string }> };

export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    await contractOwner(db, req, tenantId, false);
    return Response.json({ items: await listContractTemplates(db, tenantId) }, { headers: { "cache-control": "no-store" } });
  });
}
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId } = await contractOwner(db, req, tenantId, true);
    const b = (await readJson(req)) as Record<string, unknown>;
    // samples: true → örnek şablonların tamamı (ya da keys) eksikse yayınlanmış olarak eklenir.
    if (b.samples === true) return Response.json({ ok: true, added: await addSampleTemplates(db, tenantId, userId, Array.isArray(b.keys) ? b.keys.filter((k): k is string => typeof k === "string") : undefined) }, { status: 201 });
    return Response.json({ ok: true, id: await createContractTemplate(db, tenantId, b, userId) }, { status: 201 });
  });
}
