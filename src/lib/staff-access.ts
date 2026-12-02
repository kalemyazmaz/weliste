import { randomBytes, randomUUID } from "node:crypto";
import { Db, withTenant } from "./db";
import { AppError } from "./errors";
import { hashPassword } from "./auth";
import { audit } from "./service";

// Personel panel girişi. E-posta sağlayıcısı olmadığı için davet e-postası beklenmez: sahip personelin e-postasıyla
// giriş oluşturur, sistem geçici bir şifre üretir ve bir kez gösterir. Personel ilk girişte şifresini değiştirmeye yönlendirilir.
// Güvenlik: var olan bir hesabın şifresine dokunulmaz; şifre yenileme yalnızca hesabı başka hiçbir işletmede olmayan personel için yapılır.

export interface AccessResult { email: string; password: string | null; existing: boolean }

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // karışan karakterler (0/o, 1/l/i) yok
export function tempPassword(): string {
  const b = randomBytes(12);
  const chars = Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

async function staffRow(db: Db, tenantId: string, staffId: string) {
  const r = await withTenant(db, tenantId, (tx) => tx.query<{ id: string; name: string; user_id: string | null }>("SELECT id, name, user_id FROM staff WHERE id = $1", [staffId]));
  if (!r.rows[0]) throw new AppError(404, "not_found");
  return r.rows[0];
}

export async function grantStaffAccess(db: Db, tenantId: string, staffId: string, rawEmail: unknown, actor: string): Promise<AccessResult> {
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new AppError(422, "validation", ["email"]);
  const st = await staffRow(db, tenantId, staffId);
  if (st.user_id) throw new AppError(409, "already_linked");
  const password = tempPassword();
  const hash = await hashPassword(password);
  return db.transaction(async (tx) => {
    await tx.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const u = await tx.query<{ id: string; disabled: boolean }>("SELECT id, disabled FROM users WHERE email = $1 FOR UPDATE", [email]);
    let userId = u.rows[0]?.id;
    const existing = Boolean(userId);
    if (u.rows[0]?.disabled) throw new AppError(409, "account_disabled");
    if (!userId) {
      userId = randomUUID();
      await tx.query("INSERT INTO users (id, email, password_hash, must_change_password) VALUES ($1, $2, $3, true)", [userId, email, hash]);
    }
    const taken = await tx.query("SELECT 1 FROM staff WHERE tenant_id = $1 AND user_id = $2", [tenantId, userId]);
    if (taken.rows.length) throw new AppError(409, "user_already_linked");
    await tx.query("INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, 'staff') ON CONFLICT (tenant_id, user_id) DO NOTHING", [tenantId, userId]);
    await tx.query("UPDATE staff SET user_id = $2, email = CASE WHEN email = '' THEN $3 ELSE email END WHERE id = $1", [staffId, userId, email]);
    await audit(tx, tenantId, actor, "staff.access_grant", staffId, { existing });
    return { email, password: existing ? null : password, existing };
  });
}

export async function resetStaffAccess(db: Db, tenantId: string, staffId: string, actor: string): Promise<AccessResult> {
  const st = await staffRow(db, tenantId, staffId);
  if (!st.user_id) throw new AppError(409, "not_linked");
  const password = tempPassword();
  const hash = await hashPassword(password);
  return db.transaction(async (tx) => {
    await tx.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const m = await tx.query<{ tenant_id: string; role: string }>("SELECT tenant_id, role FROM memberships WHERE user_id = $1", [st.user_id]);
    const u = await tx.query<{ email: string; is_admin: boolean }>("SELECT email, is_admin FROM users WHERE id = $1", [st.user_id]);
    // Başka işletmede hesabı olan, bu işletmede sahip olan ya da platform yöneticisi olan kullanıcının şifresi değiştirilemez.
    if (!u.rows[0] || u.rows[0].is_admin || m.rows.some((x) => x.tenant_id !== tenantId || x.role !== "staff")) throw new AppError(409, "shared_account");
    await tx.query("UPDATE users SET password_hash = $2, must_change_password = true WHERE id = $1", [st.user_id, hash]);
    await tx.query("DELETE FROM sessions WHERE user_id = $1", [st.user_id]);
    await audit(tx, tenantId, actor, "staff.access_reset", staffId, {});
    return { email: u.rows[0].email, password, existing: false };
  });
}

export async function revokeStaffAccess(db: Db, tenantId: string, staffId: string, actor: string): Promise<void> {
  const st = await staffRow(db, tenantId, staffId);
  if (!st.user_id) return;
  await db.transaction(async (tx) => {
    await tx.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    await tx.query("UPDATE staff SET user_id = NULL WHERE id = $1", [staffId]);
    // Sahip üyeliği kaldırılmaz; yalnızca personel üyeliği.
    await tx.query("DELETE FROM memberships WHERE tenant_id = $1 AND user_id = $2 AND role = 'staff'", [tenantId, st.user_id]);
    await audit(tx, tenantId, actor, "staff.access_revoke", staffId, {});
  });
}
