import { randomUUID } from "node:crypto";
import { Db, Queryable } from "./db";

// Yönetici işlem kaydı. Her yönetim değişikliği aynı işlemde kayda yazılır: kim, ne zaman, ne değişti.
export interface Actor { id: string; email: string }

export async function adminAudit(tx: Queryable, actor: Actor | undefined, action: string, targetType: string, targetId: string, label: string, before: unknown, after: unknown): Promise<void> {
  await tx.query(
    "INSERT INTO admin_audit (id, actor_id, actor_email, action, target_type, target_id, target_label, before, after) VALUES ($9, $1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)",
    [actor?.id ?? null, actor?.email ?? "sistem", action, targetType, targetId, label.slice(0, 200), before === undefined ? null : JSON.stringify(before), after === undefined ? null : JSON.stringify(after), randomUUID()],
  );
}

// Yönetici işlemi: kiracı verisine (RLS) yönetici erişimi açık bir işlem.
export function withAdmin<T>(db: Db, fn: (tx: Queryable) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("SELECT set_config('app.admin', 'on', true)");
    return fn(tx);
  });
}

// Yalnız değişen alanları tutar (kayıt okunaklı olsun).
export function diff(before: Record<string, unknown>, after: Record<string, unknown>): { before: Record<string, unknown>; after: Record<string, unknown> } | null {
  const b: Record<string, unknown> = {}, a: Record<string, unknown> = {};
  for (const k of Object.keys(after)) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) { b[k] = before[k]; a[k] = after[k]; }
  }
  return Object.keys(a).length ? { before: b, after: a } : null;
}

export interface AuditRow { id: string; actorEmail: string; action: string; targetType: string; targetId: string; targetLabel: string; before: unknown; after: unknown; createdAt: string }

export async function listAdminAudit(db: Db, q: { targetType?: string; targetId?: string; actor?: string; limit?: number; before?: string } = {}): Promise<AuditRow[]> {
  const r = await db.transaction((tx) => tx.query<Record<string, unknown>>(
    `SELECT id, actor_email, action, target_type, target_id, target_label, before, after, created_at FROM admin_audit
     WHERE ($1::text IS NULL OR target_type = $1) AND ($2::text IS NULL OR target_id = $2) AND ($3::text IS NULL OR actor_email ILIKE '%' || $3 || '%')
       AND ($5::timestamptz IS NULL OR created_at < $5::timestamptz)
     ORDER BY created_at DESC LIMIT $4`,
    [q.targetType ?? null, q.targetId ?? null, q.actor ?? null, Math.min(500, q.limit ?? 200), q.before ?? null],
  ));
  return r.rows.map((x) => ({ id: String(x.id), actorEmail: String(x.actor_email), action: String(x.action), targetType: String(x.target_type), targetId: String(x.target_id), targetLabel: String(x.target_label), before: x.before, after: x.after, createdAt: new Date(x.created_at as string).toISOString() }));
}
