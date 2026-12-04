import { Db } from "./db";
import { AppError } from "./errors";
import { adminAudit, diff, withAdmin, type Actor } from "./admin-audit";
import { SECTOR_KEYS, SECTORS, type SectorKey } from "./sectors";

// Platform yönetimi: işletmeler (onay), abonelikler, kategoriler, rezervasyonlar, yorumlar, raporlar.
// Kiracı verisi withAdmin ile okunur; her değişiklik admin_audit'e yazılır.

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
// pg "date" sütununu yerel gece yarısı Date olarak döndürür; gün bileşenleri yerel saatten okunur (saat dilimi kayması olmasın).
const day = (v: unknown) => (v ? (v instanceof Date ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}` : String(v).slice(0, 10)) : null);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---------- İşletmeler ----------
export type ApprovalStatus = "pending" | "approved" | "rejected" | "suspended";
export const APPROVAL_LABEL: Record<ApprovalStatus, string> = { pending: "Onay bekliyor", approved: "Onaylı", rejected: "Reddedildi", suspended: "Askıya alındı" };
export type PlanStatus = "trial" | "active" | "past_due" | "cancelled";
export const PLAN_STATUS_LABEL: Record<PlanStatus, string> = { trial: "Deneme", active: "Aktif", past_due: "Ödeme gecikti", cancelled: "İptal" };

export interface AdminTenant {
  id: string; name: string; city: string; district: string; ownerName: string; sector: string | null; plan: string; createdAt: string;
  approvalStatus: ApprovalStatus; approvalNote: string; approvedAt: string | null;
  planStatus: PlanStatus; planStartedAt: string | null; planEndsAt: string | null;
  ownerEmail: string; memberCount: number; published: boolean; appointmentCount: number; paidTl: number;
}

export async function listAdminTenants(db: Db): Promise<AdminTenant[]> {
  return withAdmin(db, async (tx) => {
    const r = await tx.query<Record<string, unknown>>(
      `SELECT t.*, COALESCE(p.published, false) AS published,
              (SELECT u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = t.id AND m.role = 'owner' ORDER BY u.created_at LIMIT 1) AS owner_email,
              (SELECT count(*)::int FROM memberships m WHERE m.tenant_id = t.id) AS member_count,
              (SELECT count(*)::int FROM appointments a WHERE a.tenant_id = t.id) AS appt_count,
              (SELECT COALESCE(sum(amount_tl), 0)::float8 FROM platform_payments pp WHERE pp.tenant_id = t.id AND pp.status = 'paid') AS paid
       FROM tenants t LEFT JOIN tenant_profiles p ON p.tenant_id = t.id
       ORDER BY (t.approval_status = 'pending') DESC, t.created_at DESC LIMIT 1000`,
    );
    return r.rows.map((x) => ({
      id: String(x.id), name: String(x.name), city: String(x.city), district: String(x.district ?? ""), ownerName: String(x.owner_name ?? ""), sector: x.sector ? String(x.sector) : null, plan: String(x.plan), createdAt: iso(x.created_at)!,
      approvalStatus: x.approval_status as ApprovalStatus, approvalNote: String(x.approval_note ?? ""), approvedAt: iso(x.approved_at),
      planStatus: x.plan_status as PlanStatus, planStartedAt: day(x.plan_started_at), planEndsAt: day(x.plan_ends_at),
      ownerEmail: String(x.owner_email ?? ""), memberCount: Number(x.member_count), published: Boolean(x.published), appointmentCount: Number(x.appt_count), paidTl: Number(x.paid),
    }));
  });
}

export async function setTenantApproval(db: Db, actor: Actor | undefined, id: string, raw: unknown): Promise<void> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const status = String(b.status ?? "") as ApprovalStatus;
  if (!(status in APPROVAL_LABEL)) throw new AppError(422, "validation", ["status"]);
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 500) : "";
  if ((status === "rejected" || status === "suspended") && note.length < 3) throw new AppError(422, "validation", ["note"]);
  await withAdmin(db, async (tx) => {
    const cur = await tx.query<Record<string, unknown>>("SELECT name, approval_status, approval_note FROM tenants WHERE id = $1 FOR UPDATE", [id]);
    if (!cur.rows.length) throw new AppError(404, "not_found");
    const c = cur.rows[0];
    await tx.query("UPDATE tenants SET approval_status = $2, approval_note = $3, approved_at = CASE WHEN $2 = 'approved' THEN now() ELSE approved_at END WHERE id = $1", [id, status, note]);
    const d = diff({ status: c.approval_status, note: c.approval_note }, { status, note });
    if (d) await adminAudit(tx, actor, `tenant.${status}`, "tenant", id, String(c.name), d.before, d.after);
  });
}

// Abonelik (üyelik) değişikliği: paket, durum, başlangıç ve bitiş. Kim, ne zaman, neyi değiştirdi kayda geçer.
export async function updateSubscription(db: Db, actor: Actor | undefined, id: string, raw: unknown): Promise<void> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad: string[] = [];
  const plan = b.plan === undefined ? undefined : String(b.plan);
  const status = b.planStatus === undefined ? undefined : String(b.planStatus);
  const date = (v: unknown, f: string) => { if (v === undefined) return undefined; if (v === null || v === "") return null; if (typeof v !== "string" || !DATE.test(v)) { bad.push(f); return undefined; } return v; };
  const start = date(b.planStartedAt, "planStartedAt"), end = date(b.planEndsAt, "planEndsAt");
  if (status !== undefined && !(status in PLAN_STATUS_LABEL)) bad.push("planStatus");
  if (start && end && end < start) bad.push("planEndsAt");
  if (bad.length) throw new AppError(422, "validation", bad);
  await withAdmin(db, async (tx) => {
    if (plan !== undefined) {
      const p = await tx.query("SELECT 1 FROM packages WHERE id = $1", [plan]);
      if (!p.rows.length) throw new AppError(422, "validation", ["plan"]);
    }
    const cur = await tx.query<Record<string, unknown>>("SELECT name, plan, plan_status, plan_started_at, plan_ends_at FROM tenants WHERE id = $1 FOR UPDATE", [id]);
    if (!cur.rows.length) throw new AppError(404, "not_found");
    const c = cur.rows[0];
    const before = { plan: c.plan, planStatus: c.plan_status, planStartedAt: day(c.plan_started_at), planEndsAt: day(c.plan_ends_at) };
    const after = {
      plan: plan ?? before.plan, planStatus: status ?? before.planStatus,
      planStartedAt: start === undefined ? before.planStartedAt : start, planEndsAt: end === undefined ? before.planEndsAt : end,
    };
    if (after.planStartedAt && after.planEndsAt && after.planEndsAt < after.planStartedAt) throw new AppError(422, "validation", ["planEndsAt"]);
    await tx.query("UPDATE tenants SET plan = $2, plan_status = $3, plan_started_at = $4, plan_ends_at = $5 WHERE id = $1", [id, after.plan, after.planStatus, after.planStartedAt, after.planEndsAt]);
    const d = diff(before, after);
    if (d) await adminAudit(tx, actor, "subscription.update", "tenant", id, String(c.name), d.before, d.after);
  });
}

// İşletmenin herkese açık görünürlüğü: onaylı olmayan firma listelenmez ve sayfası açılmaz.
export async function isTenantApproved(db: Db, tenantId: string): Promise<boolean> {
  const r = await db.transaction((tx) => tx.query<{ s: string }>("SELECT approval_status AS s FROM tenants WHERE id = $1", [tenantId]));
  return r.rows[0]?.s === "approved";
}

// ---------- Kategoriler ----------
export interface SectorSetting { key: SectorKey; label: string; intro: string; listingNoun: string; active: boolean; sort: number; tenantCount: number; listedCount: number }

export async function listSectorSettings(db: Db): Promise<SectorSetting[]> {
  const r = await db.transaction(async (tx) => {
    const s = await tx.query<Record<string, unknown>>("SELECT * FROM sector_settings");
    const c = await tx.query<{ sector: string; n: number }>("SELECT sector, count(*)::int AS n FROM tenants WHERE sector IS NOT NULL GROUP BY sector");
    const l = await tx.query<{ sector: string; n: number }>("SELECT b.sector, count(*)::int AS n FROM booking_listings b JOIN tenants t ON t.id = b.tenant_id WHERE b.published AND t.approval_status = 'approved' GROUP BY b.sector");
    return { s: s.rows, c: new Map(c.rows.map((x) => [x.sector, Number(x.n)])), l: new Map(l.rows.map((x) => [x.sector, Number(x.n)])) };
  });
  const saved = new Map(r.s.map((x) => [String(x.key), x]));
  return SECTOR_KEYS.map((k, i) => {
    const x = saved.get(k);
    return {
      key: k, label: x ? String(x.label) : SECTORS[k].label, intro: x ? String(x.intro) : SECTORS[k].intro, listingNoun: x && x.listing_noun ? String(x.listing_noun) : SECTORS[k].listingNoun,
      active: x ? Boolean(x.active) : true, sort: x ? Number(x.sort) : i, tenantCount: r.c.get(k) ?? 0, listedCount: r.l.get(k) ?? 0,
    };
  }).sort((a, b) => a.sort - b.sort);
}

// Herkese açık sayfalar için: aktif kategoriler, yönetici sırası ve adlarıyla.
export async function publicSectors(db: Db): Promise<SectorSetting[]> {
  return (await listSectorSettings(db)).filter((s) => s.active);
}

export async function saveSectorSetting(db: Db, actor: Actor | undefined, key: string, raw: unknown): Promise<void> {
  if (!(SECTOR_KEYS as readonly string[]).includes(key)) throw new AppError(404, "not_found");
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad: string[] = [];
  const s = (v: unknown, min: number, max: number, f: string) => { const t = typeof v === "string" ? v.trim() : ""; if (t.length < min || t.length > max) bad.push(f); return t; };
  const label = s(b.label, 2, 60, "label"), intro = s(b.intro, 0, 300, "intro"), listingNoun = s(b.listingNoun, 2, 60, "listingNoun");
  const active = typeof b.active === "boolean" ? b.active : (bad.push("active"), true);
  const sort = Number(b.sort);
  if (!Number.isInteger(sort) || sort < 0 || sort > 99) bad.push("sort");
  if (bad.length) throw new AppError(422, "validation", bad);
  const before = (await listSectorSettings(db)).find((x) => x.key === key)!;
  await db.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO sector_settings (key, label, intro, listing_noun, active, sort, updated_at) VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, intro = EXCLUDED.intro, listing_noun = EXCLUDED.listing_noun, active = EXCLUDED.active, sort = EXCLUDED.sort, updated_at = now()`,
      [key, label, intro, listingNoun, active, sort],
    );
    const d = diff({ label: before.label, intro: before.intro, listingNoun: before.listingNoun, active: before.active, sort: before.sort }, { label, intro, listingNoun, active, sort });
    if (d) await adminAudit(tx, actor, "sector.update", "sector", key, label, d.before, d.after);
  });
}

// ---------- Rezervasyonlar ----------
export interface AdminAppointment { id: string; tenantId: string; tenantName: string; sector: string | null; customerName: string; customerPhone: string; serviceName: string; startsAt: string; status: string; priceTl: number; createdAt: string }

export async function listAllAppointments(db: Db, q: { status?: string; sector?: string; from?: string; to?: string; search?: string } = {}): Promise<AdminAppointment[]> {
  const from = q.from && DATE.test(q.from) ? q.from : null, to = q.to && DATE.test(q.to) ? q.to : null;
  return withAdmin(db, async (tx) => {
    const r = await tx.query<Record<string, unknown>>(
      `SELECT a.id, a.tenant_id, t.name AS tenant_name, t.sector, a.customer_name, a.customer_phone, a.service_name, a.starts_at, a.status, a.created_at,
              COALESCE(a.service_price_tl, 0)::float8 AS price
       FROM appointments a JOIN tenants t ON t.id = a.tenant_id
       WHERE ($1::text IS NULL OR a.status = $1) AND ($2::text IS NULL OR t.sector = $2)
         AND ($3::date IS NULL OR a.starts_at >= $3::date) AND ($4::date IS NULL OR a.starts_at < $4::date + 1)
         AND ($5::text IS NULL OR t.name ILIKE '%' || $5 || '%' OR a.customer_name ILIKE '%' || $5 || '%' OR a.customer_phone LIKE '%' || $5 || '%')
       ORDER BY a.starts_at DESC LIMIT 500`,
      [q.status || null, q.sector || null, from, to, q.search?.trim() || null],
    );
    return r.rows.map((x) => ({
      id: String(x.id), tenantId: String(x.tenant_id), tenantName: String(x.tenant_name), sector: x.sector ? String(x.sector) : null,
      customerName: String(x.customer_name), customerPhone: String(x.customer_phone), serviceName: String(x.service_name ?? ""),
      startsAt: iso(x.starts_at)!, status: String(x.status), priceTl: Number(x.price), createdAt: iso(x.created_at)!,
    }));
  });
}

// ---------- Yorumlar ----------
export interface AdminReview { id: string; tenantId: string; tenantName: string; customerName: string; rating: number; body: string; status: string; createdAt: string }

export async function listAllReviews(db: Db, status?: string): Promise<AdminReview[]> {
  return withAdmin(db, async (tx) => {
    const r = await tx.query<Record<string, unknown>>(
      `SELECT r.*, t.name AS tenant_name FROM reviews r JOIN tenants t ON t.id = r.tenant_id
       WHERE ($1::text IS NULL OR r.status = $1) ORDER BY (r.status = 'pending') DESC, r.created_at DESC LIMIT 500`,
      [status || null],
    );
    return r.rows.map((x) => ({ id: String(x.id), tenantId: String(x.tenant_id), tenantName: String(x.tenant_name), customerName: String(x.customer_name), rating: Number(x.rating), body: String(x.body), status: String(x.status), createdAt: iso(x.created_at)! }));
  });
}

export async function moderateReview(db: Db, actor: Actor | undefined, id: string, raw: unknown): Promise<void> {
  const status = String((raw as Record<string, unknown> | null)?.status ?? "");
  if (!["pending", "shown", "hidden"].includes(status)) throw new AppError(422, "validation", ["status"]);
  await withAdmin(db, async (tx) => {
    const cur = await tx.query<Record<string, unknown>>("SELECT r.status, r.customer_name, t.name FROM reviews r JOIN tenants t ON t.id = r.tenant_id WHERE r.id = $1 FOR UPDATE OF r", [id]);
    if (!cur.rows.length) throw new AppError(404, "not_found");
    await tx.query("UPDATE reviews SET status = $2 WHERE id = $1", [id, status]);
    if (cur.rows[0].status !== status) await adminAudit(tx, actor, "review.moderate", "review", id, `${cur.rows[0].name} · ${cur.rows[0].customer_name}`, { status: cur.rows[0].status }, { status });
  });
}

export async function deleteReview(db: Db, actor: Actor | undefined, id: string): Promise<void> {
  await withAdmin(db, async (tx) => {
    const cur = await tx.query<Record<string, unknown>>("DELETE FROM reviews WHERE id = $1 RETURNING tenant_id, customer_name, rating, body, status", [id]);
    if (!cur.rows.length) throw new AppError(404, "not_found");
    await adminAudit(tx, actor, "review.delete", "review", id, String(cur.rows[0].customer_name), cur.rows[0], null);
  });
}

// ---------- Raporlar ve genel bakış ----------
export interface MonthPoint { month: string; tenants: number; users: number; appointments: number; revenueTl: number; commissionTl: number }
export interface PlatformReport {
  totals: { tenants: number; approved: number; pending: number; suspended: number; users: number; listed: number; appointments: number; appointments30: number; revenueTl: number; revenue30: number; commissionTl: number; openTickets: number; pendingReviews: number; activeSubs: number; expiringSubs: number };
  months: MonthPoint[];
  bySector: Array<{ key: string; label: string; tenants: number; appointments: number }>;
  byPlan: Array<{ plan: string; tenants: number; revenueTl: number }>;
  topTenants: Array<{ id: string; name: string; appointments: number }>;
}

export async function platformReport(db: Db, months = 12): Promise<PlatformReport> {
  return withAdmin(db, async (tx) => {
    const t = (await tx.query<Record<string, unknown>>(
      `SELECT (SELECT count(*)::int FROM tenants) AS tenants,
              (SELECT count(*)::int FROM tenants WHERE approval_status = 'approved') AS approved,
              (SELECT count(*)::int FROM tenants WHERE approval_status = 'pending') AS pending,
              (SELECT count(*)::int FROM tenants WHERE approval_status = 'suspended') AS suspended,
              (SELECT count(*)::int FROM users) AS users,
              (SELECT count(*)::int FROM booking_listings b JOIN tenants x ON x.id = b.tenant_id WHERE b.published AND x.approval_status = 'approved') AS listed,
              (SELECT count(*)::int FROM appointments) AS appointments,
              (SELECT count(*)::int FROM appointments WHERE created_at > now() - interval '30 days') AS appointments30,
              (SELECT COALESCE(sum(amount_tl), 0)::float8 FROM platform_payments WHERE status = 'paid') AS revenue,
              (SELECT COALESCE(sum(amount_tl), 0)::float8 FROM platform_payments WHERE status = 'paid' AND paid_on > current_date - 30) AS revenue30,
              (SELECT COALESCE(sum(commission_tl), 0)::float8 FROM platform_payments WHERE status = 'paid') AS commission,
              (SELECT count(*)::int FROM support_tickets WHERE status IN ('open', 'waiting')) AS open_tickets,
              (SELECT count(*)::int FROM reviews WHERE status = 'pending') AS pending_reviews,
              (SELECT count(*)::int FROM tenants WHERE plan_status IN ('active', 'trial') AND (plan_ends_at IS NULL OR plan_ends_at >= current_date)) AS active_subs,
              (SELECT count(*)::int FROM tenants WHERE plan_ends_at BETWEEN current_date AND current_date + 14) AS expiring`,
    )).rows[0];
    const m = await tx.query<Record<string, unknown>>(
      `WITH m AS (SELECT generate_series(date_trunc('month', now()) - ($1::int - 1) * interval '1 month', date_trunc('month', now()), interval '1 month') AS m)
       SELECT to_char(m.m, 'YYYY-MM') AS month,
              (SELECT count(*)::int FROM tenants x WHERE date_trunc('month', x.created_at) = m.m) AS tenants,
              (SELECT count(*)::int FROM users x WHERE date_trunc('month', x.created_at) = m.m) AS users,
              (SELECT count(*)::int FROM appointments x WHERE date_trunc('month', x.starts_at) = m.m) AS appointments,
              (SELECT COALESCE(sum(amount_tl), 0)::float8 FROM platform_payments x WHERE x.status = 'paid' AND date_trunc('month', x.paid_on) = m.m) AS revenue,
              (SELECT COALESCE(sum(commission_tl), 0)::float8 FROM platform_payments x WHERE x.status = 'paid' AND date_trunc('month', x.paid_on) = m.m) AS commission
       FROM m ORDER BY m.m`,
      [Math.min(24, Math.max(1, months))],
    );
    const s = await tx.query<Record<string, unknown>>(
      `SELECT t.sector, count(DISTINCT t.id)::int AS tenants, count(a.id)::int AS appointments
       FROM tenants t LEFT JOIN appointments a ON a.tenant_id = t.id WHERE t.sector IS NOT NULL GROUP BY t.sector`,
    );
    const p = await tx.query<Record<string, unknown>>(
      `SELECT pk.id AS plan, (SELECT count(*)::int FROM tenants x WHERE x.plan = pk.id) AS tenants,
              (SELECT COALESCE(sum(amount_tl), 0)::float8 FROM platform_payments x WHERE x.package_id = pk.id AND x.status = 'paid') AS revenue
       FROM packages pk ORDER BY pk.sort`,
    );
    const top = await tx.query<Record<string, unknown>>(
      `SELECT t.id, t.name, count(a.id)::int AS n FROM tenants t JOIN appointments a ON a.tenant_id = t.id
       WHERE a.created_at > now() - interval '90 days' GROUP BY t.id, t.name ORDER BY n DESC LIMIT 8`,
    );
    const sec = new Map(s.rows.map((x) => [String(x.sector), x]));
    return {
      totals: {
        tenants: Number(t.tenants), approved: Number(t.approved), pending: Number(t.pending), suspended: Number(t.suspended), users: Number(t.users), listed: Number(t.listed),
        appointments: Number(t.appointments), appointments30: Number(t.appointments30), revenueTl: Number(t.revenue), revenue30: Number(t.revenue30), commissionTl: Number(t.commission),
        openTickets: Number(t.open_tickets), pendingReviews: Number(t.pending_reviews), activeSubs: Number(t.active_subs), expiringSubs: Number(t.expiring),
      },
      months: m.rows.map((x) => ({ month: String(x.month), tenants: Number(x.tenants), users: Number(x.users), appointments: Number(x.appointments), revenueTl: Number(x.revenue), commissionTl: Number(x.commission) })),
      bySector: SECTOR_KEYS.map((k) => ({ key: k, label: SECTORS[k].label, tenants: Number(sec.get(k)?.tenants ?? 0), appointments: Number(sec.get(k)?.appointments ?? 0) })),
      byPlan: p.rows.map((x) => ({ plan: String(x.plan), tenants: Number(x.tenants), revenueTl: Number(x.revenue) })),
      topTenants: top.rows.map((x) => ({ id: String(x.id), name: String(x.name), appointments: Number(x.n) })),
    };
  });
}
