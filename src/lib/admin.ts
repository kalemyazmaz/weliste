import { Db } from "./db";
import { AppError } from "./errors";
import { MODULES, type ModuleKey } from "./module-catalog";
import { currentUser } from "./auth";
import { adminAudit, diff, type Actor } from "./admin-audit";

// Platform yönetimi. Yalnız is_admin olan kullanıcılar; yönetici bayrağı veritabanında tutulur.
export async function requireAdmin(db: Db, token: string | null): Promise<{ id: string; email: string }> {
  const user = token ? await currentUser(db, token) : null;
  if (!user) throw new AppError(401, "unauthenticated");
  if (!user.isAdmin) throw new AppError(403, "forbidden");
  return { id: user.id, email: user.email };
}

export interface AdminUser { id: string; email: string; createdAt: string; isAdmin: boolean; disabled: boolean; tenantCount: number; tenants: string[]; memberships: Array<{ tenantId: string; name: string; role: "owner" | "staff" }>; mustChangePassword: boolean; lastSeen: string | null }

export async function listAdminUsers(db: Db): Promise<AdminUser[]> {
  const r = await db.transaction((tx) =>
    tx.query<Record<string, unknown>>(
      `SELECT u.id, u.email, u.created_at, u.is_admin, u.disabled, u.must_change_password,
              (SELECT COALESCE(json_agg(json_build_object('tenantId', t.id, 'name', t.name, 'role', m.role) ORDER BY t.name), '[]'::json) FROM memberships m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = u.id) AS memberships,
              (SELECT count(*)::int FROM memberships m WHERE m.user_id = u.id) AS tenant_count,
              (SELECT COALESCE(json_agg(t.name || ' (' || m.role || ')'), '[]'::json) FROM memberships m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = u.id) AS tenants,
              (SELECT max(s.created_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen
       FROM users u ORDER BY u.created_at DESC LIMIT 1000`,
    ),
  );
  return r.rows.map((x) => ({
    id: String(x.id), email: String(x.email), createdAt: new Date(x.created_at as string).toISOString(),
    isAdmin: Boolean(x.is_admin), disabled: Boolean(x.disabled), tenantCount: Number(x.tenant_count),
    tenants: (x.tenants as string[]) ?? [], memberships: (x.memberships as AdminUser["memberships"]) ?? [], mustChangePassword: Boolean(x.must_change_password), lastSeen: x.last_seen ? new Date(x.last_seen as string).toISOString() : null,
  }));
}

// Kullanıcı bayrakları. Yönetici kendi yönetici yetkisini düşüremez veya kendini devre dışı bırakamaz.
export async function setAdminUserFlags(db: Db, actorId: string, userId: string, raw: unknown, actor?: Actor): Promise<void> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const isAdmin = typeof b.isAdmin === "boolean" ? b.isAdmin : undefined;
  const disabled = typeof b.disabled === "boolean" ? b.disabled : undefined;
  const bad: string[] = [];
  if (isAdmin === undefined && disabled === undefined) bad.push("isAdmin");
  if (bad.length) throw new AppError(422, "validation", bad);
  if (userId === actorId && (isAdmin === false || disabled === true)) throw new AppError(422, "validation", ["self"]);
  await db.transaction(async (tx) => {
    const cur = await tx.query<{ email: string; is_admin: boolean; disabled: boolean }>("SELECT email, is_admin, disabled FROM users WHERE id = $1 FOR UPDATE", [userId]);
    if (!cur.rows.length) throw new AppError(404, "not_found");
    await tx.query("UPDATE users SET is_admin = COALESCE($2, is_admin), disabled = COALESCE($3, disabled) WHERE id = $1", [userId, isAdmin ?? null, disabled ?? null]);
    const c = cur.rows[0];
    const d = diff({ isAdmin: c.is_admin, disabled: c.disabled }, { isAdmin: isAdmin ?? c.is_admin, disabled: disabled ?? c.disabled });
    if (d) await adminAudit(tx, actor ?? { id: actorId, email: "" }, "user.update", "user", userId, c.email, d.before, d.after);
  });
  if (disabled === true) {
    // Devre dışı bırakılan kullanıcının açık oturumları kapatılır.
    await db.transaction((tx) => tx.query("DELETE FROM sessions WHERE user_id = $1", [userId]));
  }
}

export interface AdminPackage { id: string; name: string; priceTl: number; modules: string[]; active: boolean; tenantCount: number; commissionPct: number }

export async function listAdminPackages(db: Db): Promise<AdminPackage[]> {
  const r = await db.transaction((tx) =>
    tx.query<Record<string, unknown>>(
      `SELECT p.id, p.name, p.price_tl::float8 AS price, p.modules, p.active, p.commission_pct::float8 AS commission,
              (SELECT count(*)::int FROM tenants t WHERE t.plan = p.id) AS tenant_count
       FROM packages p ORDER BY p.sort`,
    ),
  );
  return r.rows.map((x) => ({
    id: String(x.id), name: String(x.name), priceTl: Number(x.price), modules: (x.modules as string[]) ?? [], active: Boolean(x.active), tenantCount: Number(x.tenant_count), commissionPct: Number(x.commission ?? 0),
  }));
}

export async function saveAdminPackage(db: Db, id: string, raw: unknown, actor?: Actor): Promise<void> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad: string[] = [];
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 60) : "";
  if (name.length < 2) bad.push("name");
  const price = Number(b.priceTl);
  if (!Number.isFinite(price) || price < 0 || price > 1e7) bad.push("priceTl");
  const known = new Set<string>(MODULES.map((m) => m.key));
  const modules = Array.isArray(b.modules) && b.modules.every((x) => typeof x === "string" && known.has(x)) ? [...new Set(b.modules as string[])] : null;
  if (!modules) bad.push("modules");
  const active = typeof b.active === "boolean" ? b.active : undefined;
  const commission = b.commissionPct === undefined ? undefined : Number(b.commissionPct);
  if (commission !== undefined && (!Number.isFinite(commission) || commission < 0 || commission > 100)) bad.push("commissionPct");
  if (bad.length) throw new AppError(422, "validation", bad);
  await db.transaction(async (tx) => {
    const cur = await tx.query<Record<string, unknown>>("SELECT name, price_tl::float8 AS price, modules, active, commission_pct::float8 AS commission FROM packages WHERE id = $1 FOR UPDATE", [id]);
    if (!cur.rows.length) throw new AppError(404, "not_found");
    await tx.query("UPDATE packages SET name = $2, price_tl = $3, modules = $4::jsonb, active = COALESCE($5, active), commission_pct = COALESCE($6, commission_pct) WHERE id = $1",
      [id, name, price, JSON.stringify(modules), active ?? null, commission ?? null]);
    const c = cur.rows[0];
    const d = diff({ name: c.name, priceTl: Number(c.price), modules: c.modules, active: c.active, commissionPct: Number(c.commission) },
      { name, priceTl: price, modules, active: active ?? c.active, commissionPct: commission ?? Number(c.commission) });
    if (d) await adminAudit(tx, actor, "package.update", "package", id, name, d.before, d.after);
  });
}

export interface AdminModule { key: ModuleKey; label: string; desc: string; sectors: string[]; enabled: boolean }

export async function listAdminModules(db: Db): Promise<AdminModule[]> {
  const flags = await db.transaction((tx) => tx.query<{ key: string; enabled: boolean }>("SELECT key, enabled FROM module_flags"));
  const map = new Map(flags.rows.map((f) => [f.key, f.enabled]));
  return MODULES.map((m) => ({ key: m.key, label: m.label, desc: m.desc, sectors: [...m.sectors], enabled: map.get(m.key) ?? true }));
}

export async function setAdminModule(db: Db, key: string, raw: unknown, actor?: Actor): Promise<void> {
  if (!MODULES.some((m) => m.key === key)) throw new AppError(404, "not_found");
  const enabled = (raw as Record<string, unknown> | null)?.enabled;
  if (typeof enabled !== "boolean") throw new AppError(422, "validation", ["enabled"]);
  await db.transaction(async (tx) => {
    const cur = await tx.query<{ enabled: boolean }>("SELECT enabled FROM module_flags WHERE key = $1", [key]);
    const was = cur.rows[0]?.enabled ?? true;
    await tx.query("INSERT INTO module_flags (key, enabled) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled", [key, enabled]);
    if (was !== enabled) await adminAudit(tx, actor, "module.update", "module", key, MODULES.find((m) => m.key === key)!.label, { enabled: was }, { enabled });
  });
}
