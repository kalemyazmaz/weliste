import { randomUUID } from "node:crypto";
import { Db, withTenant } from "./db";
import { AppError } from "./errors";
import { audit } from "./service";

// Stüdyo notları: ekip içi kısa notlar ve yapılacaklar. Açık notlar önce, en yeniler üstte; en fazla 200 not.
export interface StudioNote { id: string; title: string; body: string; done: boolean; createdAt: string }

const toNote = (x: Record<string, unknown>): StudioNote => ({ id: String(x.id), title: String(x.title), body: String(x.body), done: Boolean(x.done), createdAt: new Date(x.created_at as string).toISOString() });

export async function listNotes(db: Db, tenantId: string, limit = 20): Promise<StudioNote[]> {
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<Record<string, unknown>>("SELECT id, title, body, done, created_at FROM studio_notes ORDER BY done, created_at DESC LIMIT $1", [Math.min(100, Math.max(1, limit))]);
    return r.rows.map(toNote);
  });
}

export async function addNote(db: Db, tenantId: string, raw: unknown, actor?: string): Promise<StudioNote> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const title = typeof b.title === "string" ? b.title.trim() : "";
  const body = typeof b.body === "string" ? b.body.trim() : "";
  const bad: string[] = [];
  if (title.length < 1 || title.length > 120) bad.push("title");
  if (body.length > 500) bad.push("body");
  if (bad.length) throw new AppError(422, "validation", bad);
  return withTenant(db, tenantId, async (tx) => {
    const n = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM studio_notes");
    if (n.rows[0].n >= 200) throw new AppError(422, "validation", ["limit"]);
    const r = await tx.query<Record<string, unknown>>(
      "INSERT INTO studio_notes (id, tenant_id, title, body, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id, title, body, done, created_at",
      [randomUUID(), tenantId, title, body, actor ?? null],
    );
    await audit(tx, tenantId, actor, "note.add", String(r.rows[0].id), {});
    return toNote(r.rows[0]);
  });
}

export async function setNoteDone(db: Db, tenantId: string, id: string, raw: unknown, actor?: string): Promise<void> {
  const done = (raw as Record<string, unknown> | null)?.done;
  if (typeof done !== "boolean") throw new AppError(422, "validation", ["done"]);
  await withTenant(db, tenantId, async (tx) => {
    const r = await tx.query("UPDATE studio_notes SET done = $2 WHERE id = $1 RETURNING id", [id, done]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    await audit(tx, tenantId, actor, done ? "note.done" : "note.reopen", id, {});
  });
}

export async function deleteNote(db: Db, tenantId: string, id: string, actor?: string): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    const r = await tx.query("DELETE FROM studio_notes WHERE id = $1 RETURNING id", [id]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    await audit(tx, tenantId, actor, "note.delete", id, {});
  });
}
