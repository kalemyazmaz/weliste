import { getDb } from "@/lib/db";
import { readJson, readToken, route } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security";
import { requireAdmin } from "@/lib/admin";
import { adminHandler } from "@/lib/admin-api";

type Ctx = { params: Promise<{ resource: string; id: string }> };
type Fn = (...a: unknown[]) => Promise<unknown>;

export async function GET(req: Request, ctx: Ctx) {
  return route(async () => {
    const db = getDb();
    const admin = await requireAdmin(db, readToken(req));
    const { resource, id } = await ctx.params;
    return Response.json(await (adminHandler(resource, "get") as Fn)(db, admin, id));
  });
}

export async function PATCH(req: Request, ctx: Ctx) {
  return route(async () => {
    assertSameOrigin(req);
    const db = getDb();
    const admin = await requireAdmin(db, readToken(req));
    const { resource, id } = await ctx.params;
    const out = await (adminHandler(resource, "update") as Fn)(db, admin, id, await readJson(req));
    return Response.json(out && typeof out === "object" ? out : { ok: true });
  });
}

export async function DELETE(req: Request, ctx: Ctx) {
  return route(async () => {
    assertSameOrigin(req);
    const db = getDb();
    const admin = await requireAdmin(db, readToken(req));
    const { resource, id } = await ctx.params;
    await (adminHandler(resource, "remove") as Fn)(db, admin, id);
    return Response.json({ ok: true });
  });
}
