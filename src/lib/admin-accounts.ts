import { randomUUID } from "node:crypto";
import { Db, withTenant } from "./db";
import { checkImage, parseInstagram, saveBusinessProfile } from "./business-profile";
import { AppError } from "./errors";
import { adminAudit, diff, withAdmin, type Actor } from "./admin-audit";
import { hashPassword, validateEmail } from "./auth";
import { isSectorKey } from "./sectors";
import { PROVINCES, isValidLocation } from "./tr-locations";
import { tempPassword } from "./staff-access";
import type { ApprovalStatus } from "./admin-platform";

// Yönetici tarafından işletme ve kullanıcı ekleme/düzenleme.
// E-posta sağlayıcısı olmadığı için yeni hesaplara geçici şifre üretilir ve yöneticiye bir kez gösterilir;
// kullanıcı ilk girişte şifresini değiştirmeye yönlendirilir. Var olan bir hesabın şifresi yalnızca açıkça "geçici şifre oluştur" ile değişir.

export interface NewAccount { email: string; password: string | null; existing: boolean }

const str = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

function tenantFields(b: Record<string, unknown>, bad: string[]) {
  const name = str(b.name), ownerName = str(b.ownerName), city = str(b.city), district = str(b.district);
  if (name.length < 2 || name.length > 120) bad.push("name");
  if (ownerName.length < 3 || ownerName.length > 120) bad.push("ownerName");
  if (!isSectorKey(b.sector)) bad.push("sector");
  if (!PROVINCES.includes(city)) bad.push("city");
  else if (!isValidLocation(city, district)) bad.push("district");
  return { name, ownerName, city, district, sector: String(b.sector ?? "") };
}

// Yeni işletme: sahibi verilen e-posta. Hesap yoksa geçici şifreyle açılır; varsa (devre dışı değilse) sahip olarak bağlanır.
export async function adminCreateTenant(db: Db, actor: Actor, raw: unknown): Promise<NewAccount & { tenantId: string }> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad: string[] = [];
  const f = tenantFields(b, bad);
  let email = "";
  try { email = validateEmail(b.ownerEmail); } catch { bad.push("ownerEmail"); }
  const plan = str(b.plan) || "starter";
  const approval = (str(b.approvalStatus) || "approved") as ApprovalStatus;
  if (approval !== "approved" && approval !== "pending") bad.push("approvalStatus");
  if (bad.length) throw new AppError(422, "validation", bad);
  const password = tempPassword();
  const hash = await hashPassword(password);
  const tenantId = `t-${randomUUID().slice(0, 8)}`;
  return withAdmin(db, async (tx) => {
    const p = await tx.query("SELECT 1 FROM packages WHERE id = $1", [plan]);
    if (!p.rows.length) throw new AppError(422, "validation", ["plan"]);
    const u = await tx.query<{ id: string; disabled: boolean }>("SELECT id, disabled FROM users WHERE email = $1 FOR UPDATE", [email]);
    if (u.rows[0]?.disabled) throw new AppError(409, "account_disabled");
    const existing = Boolean(u.rows[0]);
    const userId = u.rows[0]?.id ?? randomUUID();
    if (!existing) await tx.query("INSERT INTO users (id, email, password_hash, must_change_password) VALUES ($1, $2, $3, true)", [userId, email, hash]);
    await tx.query(
      `INSERT INTO tenants (id, name, city, district, owner_name, plan, sector, approval_status, approved_at, plan_status, plan_started_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $8 = 'approved' THEN now() END, 'trial', current_date)`,
      [tenantId, f.name, f.city, f.district, f.ownerName, plan, f.sector, approval],
    );
    await tx.query("INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, 'owner')", [tenantId, userId]);
    await adminAudit(tx, actor, "tenant.create", "tenant", tenantId, f.name, null, { ...f, plan, approvalStatus: approval, ownerEmail: email, newAccount: !existing });
    return { tenantId, email, password: existing ? null : password, existing };
  });
}

// İşletme bilgileri: ad, kategori, il/ilçe, yetkili. Yayındaki listeleme kaydı da güncellenir.
export async function adminUpdateTenant(db: Db, actor: Actor, id: string, raw: unknown): Promise<void> {
  const bad: string[] = [];
  const f = tenantFields((raw ?? {}) as Record<string, unknown>, bad);
  if (bad.length) throw new AppError(422, "validation", bad);
  await withAdmin(db, async (tx) => {
    const cur = await tx.query<Record<string, unknown>>("SELECT name, owner_name, city, district, sector FROM tenants WHERE id = $1 FOR UPDATE", [id]);
    if (!cur.rows.length) throw new AppError(404, "not_found");
    const c = cur.rows[0];
    await tx.query("UPDATE tenants SET name = $2, owner_name = $3, city = $4, district = $5, sector = $6 WHERE id = $1", [id, f.name, f.ownerName, f.city, f.district, f.sector]);
    await tx.query("UPDATE booking_listings SET name = $2, city = $3, sector = $4, updated_at = now() WHERE tenant_id = $1", [id, f.name, f.city, f.sector]);
    const d = diff(
      { name: c.name, ownerName: c.owner_name, city: c.city, district: c.district ?? "", sector: c.sector },
      { name: f.name, ownerName: f.ownerName, city: f.city, district: f.district, sector: f.sector },
    );
    if (d) await adminAudit(tx, actor, "tenant.update", "tenant", id, f.name, d.before, d.after);
  });
}

type Role = "owner" | "staff";
const isRole = (v: unknown): v is Role => v === "owner" || v === "staff";

// Yeni kullanıcı: geçici şifreyle açılır; istenirse bir işletmeye sahip ya da ekip üyesi olarak eklenir.
export async function adminCreateUser(db: Db, actor: Actor, raw: unknown): Promise<NewAccount> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad: string[] = [];
  let email = "";
  try { email = validateEmail(b.email); } catch { bad.push("email"); }
  const tenantId = str(b.tenantId);
  if (tenantId && !isRole(b.role)) bad.push("role");
  const isAdmin = b.isAdmin === true;
  if (bad.length) throw new AppError(422, "validation", bad);
  const password = tempPassword();
  const hash = await hashPassword(password);
  const userId = randomUUID();
  return withAdmin(db, async (tx) => {
    const ex = await tx.query("SELECT 1 FROM users WHERE email = $1", [email]);
    if (ex.rows.length) throw new AppError(409, "email_taken");
    await tx.query("INSERT INTO users (id, email, password_hash, must_change_password, is_admin) VALUES ($1, $2, $3, true, $4)", [userId, email, hash, isAdmin]);
    let tenantName = "";
    if (tenantId) {
      const t = await tx.query<{ name: string }>("SELECT name FROM tenants WHERE id = $1", [tenantId]);
      if (!t.rows.length) throw new AppError(422, "validation", ["tenantId"]);
      tenantName = t.rows[0].name;
      await tx.query("INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, $3)", [tenantId, userId, b.role]);
    }
    await adminAudit(tx, actor, "user.create", "user", userId, email, null, { email, isAdmin, tenant: tenantName || null, role: tenantId ? b.role : null });
    return { email, password, existing: false };
  });
}

// Kullanıcı düzenleme işlemleri (kind ile seçilir):
//  email: e-posta değiştir · password: geçici şifre üret (açık oturumlar kapanır)
//  addMembership: işletmeye ekle/rolünü değiştir · removeMembership: işletmeden çıkar (son sahip çıkarılamaz)
export async function adminUpdateUser(db: Db, actor: Actor, id: string, raw: unknown): Promise<{ password?: string }> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const kind = b.kind;
  const password = kind === "password" ? tempPassword() : "";
  const hash = password ? await hashPassword(password) : "";
  return withAdmin(db, async (tx) => {
    const cur = await tx.query<{ email: string }>("SELECT email FROM users WHERE id = $1 FOR UPDATE", [id]);
    if (!cur.rows.length) throw new AppError(404, "not_found");
    const label = cur.rows[0].email;
    if (kind === "email") {
      let email = "";
      try { email = validateEmail(b.email); } catch { throw new AppError(422, "validation", ["email"]); }
      if (email === label) return {};
      const ex = await tx.query("SELECT 1 FROM users WHERE email = $1 AND id <> $2", [email, id]);
      if (ex.rows.length) throw new AppError(409, "email_taken");
      await tx.query("UPDATE users SET email = $2 WHERE id = $1", [id, email]);
      await adminAudit(tx, actor, "user.email", "user", id, email, { email: label }, { email });
      return {};
    }
    if (kind === "password") {
      if (id === actor.id) throw new AppError(422, "validation", ["self"]);
      await tx.query("UPDATE users SET password_hash = $2, must_change_password = true WHERE id = $1", [id, hash]);
      await tx.query("DELETE FROM sessions WHERE user_id = $1", [id]);
      await adminAudit(tx, actor, "user.password_reset", "user", id, label, null, { temporary: true });
      return { password };
    }
    const tenantId = str(b.tenantId);
    const t = await tx.query<{ name: string }>("SELECT name FROM tenants WHERE id = $1", [tenantId]);
    if (!t.rows.length) throw new AppError(422, "validation", ["tenantId"]);
    const prev = await tx.query<{ role: Role }>("SELECT role FROM memberships WHERE tenant_id = $1 AND user_id = $2", [tenantId, id]);
    const before = prev.rows[0]?.role ?? null;
    const owners = async () => Number((await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM memberships WHERE tenant_id = $1 AND role = 'owner'", [tenantId])).rows[0].n);
    if (kind === "addMembership") {
      if (!isRole(b.role)) throw new AppError(422, "validation", ["role"]);
      if (before === b.role) return {};
      if (before === "owner" && (await owners()) <= 1) throw new AppError(409, "last_owner");
      await tx.query("INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT (tenant_id, user_id) DO UPDATE SET role = EXCLUDED.role", [tenantId, id, b.role]);
      await adminAudit(tx, actor, "user.membership", "user", id, label, { tenant: t.rows[0].name, role: before }, { tenant: t.rows[0].name, role: b.role });
      return {};
    }
    if (kind === "removeMembership") {
      if (!before) return {};
      if (before === "owner" && (await owners()) <= 1) throw new AppError(409, "last_owner");
      // Personel kaydı varsa hesap bağlantısı kopar (personel silinmez). staff tablosu kiracıya göre süzülür.
      await tx.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      await tx.query("UPDATE staff SET user_id = NULL WHERE tenant_id = $1 AND user_id = $2", [tenantId, id]);
      await tx.query("DELETE FROM memberships WHERE tenant_id = $1 AND user_id = $2", [tenantId, id]);
      await adminAudit(tx, actor, "user.membership", "user", id, label, { tenant: t.rows[0].name, role: before }, { tenant: t.rows[0].name, role: null });
      return {};
    }
    throw new AppError(422, "validation", ["kind"]);
  });
}

// Firmaya özel içerik (ön yüzde firma sayfasından): açıklama, telefon, adres, Instagram, kapak ve logo.
// Yalnız gönderilen alanlar değişir; kapak/logo için null kaldırır. Firmanın kendi kaydetme kuralları aynen uygulanır.
export async function adminUpdateTenantContent(db: Db, actor: Actor, id: string, raw: unknown): Promise<void> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad: string[] = [];
  const text = (k: string, max: number): string | undefined => {
    if (!(k in b)) return undefined;
    if (typeof b[k] !== "string" || (b[k] as string).trim().length > max) { bad.push(k); return undefined; }
    return (b[k] as string).trim();
  };
  const description = text("description", 2000);
  const phone = text("phone", 30);
  const address = text("address", 300);
  const instagram = "instagram" in b ? parseInstagram(b.instagram) : undefined;
  if (instagram === null) bad.push("instagram");
  for (const k of ["cover", "logo"] as const) if (k in b) { try { checkImage(b[k], k); } catch { bad.push(k); } }
  if (bad.length) throw new AppError(422, "validation", bad);
  const before = await withAdmin(db, async (tx) => {
    const t = await tx.query<{ name: string }>("SELECT name FROM tenants WHERE id = $1", [id]);
    if (!t.rows.length) throw new AppError(404, "not_found");
    const p = await tx.query<Record<string, unknown>>("SELECT description, phone, address, instagram, cover IS NOT NULL AS has_cover, logo IS NOT NULL AS has_logo FROM tenant_profiles WHERE tenant_id = $1", [id]);
    return { name: t.rows[0].name, row: p.rows[0] ?? {} };
  });
  if (description !== undefined) {
    await withTenant(db, id, (tx) => tx.query(
      `INSERT INTO tenant_profiles (tenant_id, description, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (tenant_id) DO UPDATE SET description = EXCLUDED.description, updated_at = now()`, [id, description]));
  }
  const rest: Record<string, unknown> = {};
  if (phone !== undefined) rest.phone = phone;
  if (address !== undefined) rest.address = address;
  if (instagram != null) rest.instagram = instagram;
  if ("cover" in b) { rest.cover = b.cover ?? null; rest.coverFit = null; }
  if ("logo" in b) { rest.logo = b.logo ?? null; rest.logoFit = null; }
  // saveBusinessProfile listeleme kaydını (açıklama dahil) da günceller; yalnız açıklama değiştiyse boş gövdeyle çağrılır.
  await saveBusinessProfile(db, id, rest, actor.id);
  const r = before.row;
  const img = (k: "cover" | "logo", had: unknown) => (k in b ? (b[k] ? "yeni görsel" : "kaldırıldı") : had ? "var" : "yok");
  const d = diff(
    { description: r.description ?? "", phone: r.phone ?? "", address: r.address ?? "", instagram: r.instagram ?? "", cover: r.has_cover ? "var" : "yok", logo: r.has_logo ? "var" : "yok" },
    { description: description ?? r.description ?? "", phone: phone ?? r.phone ?? "", address: address ?? r.address ?? "", instagram: instagram ?? r.instagram ?? "", cover: img("cover", r.has_cover), logo: img("logo", r.has_logo) },
  );
  if (d) await withAdmin(db, (tx) => adminAudit(tx, actor, "tenant.content", "tenant", id, before.name, d.before, d.after));
}
