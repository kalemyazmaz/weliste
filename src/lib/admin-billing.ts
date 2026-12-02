import { randomUUID } from "node:crypto";
import { Db, Queryable } from "./db";
import { AppError } from "./errors";
import { adminAudit, diff, withAdmin, type Actor } from "./admin-audit";

// Platform tahsilatları (elle kayıt), kampanyalar (promosyon kodu) ve komisyonlar (abonelik ödemesi üzerinden).

const DATE = /^\d{4}-\d{2}-\d{2}$/;
// pg "date" sütununu yerel gece yarısı Date olarak döndürür; gün bileşenleri yerel saatten okunur (saat dilimi kayması olmasın).
const day = (v: unknown) => (v ? (v instanceof Date ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}` : String(v).slice(0, 10)) : null);
const money = (n: number) => Math.round(n * 100) / 100;
export const METHODS = { havale: "Havale / EFT", kart: "Kredi kartı", nakit: "Nakit", diger: "Diğer" } as const;
export type PayMethod = keyof typeof METHODS;

// ---------- Kampanyalar ----------
export interface Campaign {
  id: string; title: string; description: string; code: string; discountType: "percent" | "amount"; discountValue: number;
  packages: string[]; startsOn: string | null; endsOn: string | null; usageLimit: number | null; active: boolean; showPublic: boolean; used: number; createdAt: string;
}

const toCampaign = (x: Record<string, unknown>): Campaign => ({
  id: String(x.id), title: String(x.title), description: String(x.description), code: String(x.code), discountType: x.discount_type as Campaign["discountType"],
  discountValue: Number(x.discount_value), packages: (x.packages as string[]) ?? [], startsOn: day(x.starts_on), endsOn: day(x.ends_on),
  usageLimit: x.usage_limit === null || x.usage_limit === undefined ? null : Number(x.usage_limit), active: Boolean(x.active), showPublic: Boolean(x.show_public),
  used: Number(x.used ?? 0), createdAt: new Date(x.created_at as string).toISOString(),
});

export async function listCampaigns(db: Db): Promise<Campaign[]> {
  const r = await db.transaction((tx) => tx.query<Record<string, unknown>>(
    "SELECT c.*, (SELECT count(*)::int FROM platform_payments p WHERE p.campaign_id = c.id AND p.status = 'paid') AS used FROM campaigns c ORDER BY c.created_at DESC",
  ));
  return r.rows.map(toCampaign);
}

// Herkese açık (İşletmeler için sayfası): yayında, tarihi geçerli ve limiti dolmamış kampanyalar.
export async function publicCampaigns(db: Db): Promise<Campaign[]> {
  const today = new Date().toISOString().slice(0, 10);
  return (await listCampaigns(db)).filter((c) => c.active && c.showPublic && usable(c, today));
}

function usable(c: Campaign, date: string): boolean {
  if (!c.active) return false;
  if (c.startsOn && date < c.startsOn) return false;
  if (c.endsOn && date > c.endsOn) return false;
  if (c.usageLimit !== null && c.used >= c.usageLimit) return false;
  return true;
}

function parseCampaign(raw: unknown, packageIds: Set<string>) {
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad: string[] = [];
  const s = (v: unknown, min: number, max: number, f: string) => { const t = typeof v === "string" ? v.trim() : ""; if (t.length < min || t.length > max) bad.push(f); return t; };
  const title = s(b.title, 2, 120, "title"), description = s(b.description ?? "", 0, 500, "description");
  const code = (typeof b.code === "string" ? b.code.trim().toUpperCase() : "");
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) bad.push("code");
  const discountType = b.discountType === "amount" ? "amount" : b.discountType === "percent" ? "percent" : (bad.push("discountType"), "percent");
  const value = Number(b.discountValue);
  if (!Number.isFinite(value) || value <= 0 || (discountType === "percent" && value > 100) || value > 1e7) bad.push("discountValue");
  const packages = Array.isArray(b.packages) ? [...new Set(b.packages.filter((x): x is string => typeof x === "string"))] : [];
  if (packages.some((p) => !packageIds.has(p))) bad.push("packages");
  const date = (v: unknown, f: string) => { if (v === undefined || v === null || v === "") return null; if (typeof v !== "string" || !DATE.test(v)) { bad.push(f); return null; } return v; };
  const startsOn = date(b.startsOn, "startsOn"), endsOn = date(b.endsOn, "endsOn");
  if (startsOn && endsOn && endsOn < startsOn) bad.push("endsOn");
  const limit = b.usageLimit === undefined || b.usageLimit === null || b.usageLimit === "" ? null : Number(b.usageLimit);
  if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 1e6)) bad.push("usageLimit");
  const active = b.active === undefined ? true : b.active === true;
  const showPublic = b.showPublic === true;
  if (bad.length) throw new AppError(422, "validation", bad);
  return { title, description, code, discountType, discountValue: money(value), packages, startsOn, endsOn, usageLimit: limit, active, showPublic };
}

async function packageIds(tx: Queryable) { return new Set((await tx.query<{ id: string }>("SELECT id FROM packages")).rows.map((r) => r.id)); }

export async function saveCampaign(db: Db, actor: Actor | undefined, id: string | null, raw: unknown): Promise<string> {
  return db.transaction(async (tx) => {
    const c = parseCampaign(raw, await packageIds(tx));
    const dup = await tx.query("SELECT 1 FROM campaigns WHERE code = $1 AND id <> $2", [c.code, id ?? ""]);
    if (dup.rows.length) throw new AppError(409, "duplicate_code");
    const vals = [c.title, c.description, c.code, c.discountType, c.discountValue, JSON.stringify(c.packages), c.startsOn, c.endsOn, c.usageLimit, c.active, c.showPublic];
    if (!id) {
      const nid = randomUUID();
      await tx.query("INSERT INTO campaigns (id, title, description, code, discount_type, discount_value, packages, starts_on, ends_on, usage_limit, active, show_public) VALUES ($12, $1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11)", [...vals, nid]);
      await adminAudit(tx, actor, "campaign.create", "campaign", nid, c.code, null, c);
      return nid;
    }
    const cur = await tx.query<Record<string, unknown>>("SELECT * FROM campaigns WHERE id = $1 FOR UPDATE", [id]);
    if (!cur.rows.length) throw new AppError(404, "not_found");
    await tx.query("UPDATE campaigns SET title = $1, description = $2, code = $3, discount_type = $4, discount_value = $5, packages = $6::jsonb, starts_on = $7, ends_on = $8, usage_limit = $9, active = $10, show_public = $11 WHERE id = $12", [...vals, id]);
    const old = toCampaign(cur.rows[0]);
    const d = diff({ title: old.title, description: old.description, code: old.code, discountType: old.discountType, discountValue: old.discountValue, packages: old.packages, startsOn: old.startsOn, endsOn: old.endsOn, usageLimit: old.usageLimit, active: old.active, showPublic: old.showPublic }, c);
    if (d) await adminAudit(tx, actor, "campaign.update", "campaign", id, c.code, d.before, d.after);
    return id;
  });
}

export async function deleteCampaign(db: Db, actor: Actor | undefined, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.query<Record<string, unknown>>("DELETE FROM campaigns WHERE id = $1 RETURNING code, title", [id]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    await adminAudit(tx, actor, "campaign.delete", "campaign", id, String(r.rows[0].code), r.rows[0], null);
  });
}

// ---------- Ödemeler ----------
export interface PlatformPayment {
  id: string; tenantId: string | null; tenantName: string; packageId: string; periodStart: string; periodEnd: string;
  listTl: number; discountTl: number; amountTl: number; campaignCode: string; commissionPct: number; commissionTl: number;
  method: PayMethod; status: "paid" | "refunded"; note: string; paidOn: string; createdAt: string;
}
const toPayment = (x: Record<string, unknown>): PlatformPayment => ({
  id: String(x.id), tenantId: x.tenant_id ? String(x.tenant_id) : null, tenantName: String(x.tenant_name), packageId: String(x.package_id),
  periodStart: day(x.period_start)!, periodEnd: day(x.period_end)!, listTl: Number(x.list_tl), discountTl: Number(x.discount_tl), amountTl: Number(x.amount_tl),
  campaignCode: String(x.campaign_code ?? ""), commissionPct: Number(x.commission_pct), commissionTl: Number(x.commission_tl), method: x.method as PayMethod,
  status: x.status as PlatformPayment["status"], note: String(x.note ?? ""), paidOn: day(x.paid_on)!, createdAt: new Date(x.created_at as string).toISOString(),
});

export async function listPayments(db: Db, q: { tenantId?: string; from?: string; to?: string } = {}): Promise<PlatformPayment[]> {
  const r = await db.transaction((tx) => tx.query<Record<string, unknown>>(
    `SELECT * FROM platform_payments WHERE ($1::text IS NULL OR tenant_id = $1) AND ($2::date IS NULL OR paid_on >= $2::date) AND ($3::date IS NULL OR paid_on <= $3::date)
     ORDER BY paid_on DESC, created_at DESC LIMIT 1000`,
    [q.tenantId || null, q.from && DATE.test(q.from) ? q.from : null, q.to && DATE.test(q.to) ? q.to : null],
  ));
  return r.rows.map(toPayment);
}

// Ödeme hesabı: liste fiyatı (varsayılan paket fiyatı) − kampanya indirimi = tahsilat; komisyon = tahsilat × paket oranı.
export function priceWithCampaign(listTl: number, c: Pick<Campaign, "discountType" | "discountValue"> | null): { discountTl: number; amountTl: number } {
  if (!c) return { discountTl: 0, amountTl: money(listTl) };
  const d = c.discountType === "percent" ? (listTl * c.discountValue) / 100 : c.discountValue;
  const discountTl = money(Math.min(listTl, d));
  return { discountTl, amountTl: money(listTl - discountTl) };
}

export async function createPayment(db: Db, actor: Actor | undefined, raw: unknown): Promise<string> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad: string[] = [];
  const tenantId = typeof b.tenantId === "string" ? b.tenantId : "";
  const packageId = typeof b.packageId === "string" ? b.packageId : "";
  const periodStart = typeof b.periodStart === "string" && DATE.test(b.periodStart) ? b.periodStart : (bad.push("periodStart"), "");
  const periodEnd = typeof b.periodEnd === "string" && DATE.test(b.periodEnd) ? b.periodEnd : (bad.push("periodEnd"), "");
  if (periodStart && periodEnd && periodEnd < periodStart) bad.push("periodEnd");
  const paidOn = typeof b.paidOn === "string" && DATE.test(b.paidOn) ? b.paidOn : new Date().toISOString().slice(0, 10);
  const method = (typeof b.method === "string" && b.method in METHODS ? b.method : (bad.push("method"), "havale")) as PayMethod;
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 500) : "";
  const code = typeof b.campaignCode === "string" ? b.campaignCode.trim().toUpperCase() : "";
  const extend = b.extendSubscription === true;
  if (!tenantId) bad.push("tenantId");
  if (!packageId) bad.push("packageId");
  if (bad.length) throw new AppError(422, "validation", bad);
  return withAdmin(db, async (tx) => {
    const t = await tx.query<{ name: string; plan: string; plan_status: string; plan_started_at: unknown; plan_ends_at: unknown }>("SELECT name, plan, plan_status, plan_started_at, plan_ends_at FROM tenants WHERE id = $1 FOR UPDATE", [tenantId]);
    if (!t.rows.length) throw new AppError(422, "validation", ["tenantId"]);
    const p = await tx.query<{ price: number; commission: number; name: string }>("SELECT price_tl::float8 AS price, commission_pct::float8 AS commission, name FROM packages WHERE id = $1", [packageId]);
    if (!p.rows.length) throw new AppError(422, "validation", ["packageId"]);
    const listTl = b.listTl === undefined || b.listTl === "" ? Number(p.rows[0].price) : Number(b.listTl);
    if (!Number.isFinite(listTl) || listTl < 0 || listTl > 1e7) throw new AppError(422, "validation", ["listTl"]);
    let campaign: Campaign | null = null;
    if (code) {
      const c = await tx.query<Record<string, unknown>>("SELECT c.*, (SELECT count(*)::int FROM platform_payments x WHERE x.campaign_id = c.id AND x.status = 'paid') AS used FROM campaigns c WHERE code = $1", [code]);
      campaign = c.rows[0] ? toCampaign(c.rows[0]) : null;
      if (!campaign || !usable(campaign, paidOn) || (campaign.packages.length && !campaign.packages.includes(packageId))) throw new AppError(422, "validation", ["campaignCode"]);
    }
    const { discountTl, amountTl } = priceWithCampaign(listTl, campaign);
    const pct = Number(p.rows[0].commission);
    const commissionTl = money((amountTl * pct) / 100);
    const id = randomUUID();
    await tx.query(
      `INSERT INTO platform_payments (id, tenant_id, tenant_name, package_id, period_start, period_end, list_tl, discount_tl, amount_tl, campaign_id, campaign_code, commission_pct, commission_tl, method, note, paid_on, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
      [id, tenantId, t.rows[0].name, packageId, periodStart, periodEnd, money(listTl), discountTl, amountTl, campaign?.id ?? null, campaign?.code ?? "", pct, commissionTl, method, note, paidOn, actor?.id ?? null],
    );
    await adminAudit(tx, actor, "payment.create", "payment", id, `${t.rows[0].name} · ${amountTl} TL`, null, { tenantId, packageId, periodStart, periodEnd, listTl, discountTl, amountTl, campaign: campaign?.code ?? null, commissionTl, method, paidOn });
    if (extend) {
      const c = t.rows[0];
      const before = { plan: c.plan, planStatus: c.plan_status, planStartedAt: day(c.plan_started_at), planEndsAt: day(c.plan_ends_at) };
      const after = { plan: packageId, planStatus: "active", planStartedAt: before.planStartedAt && before.planStartedAt < periodStart ? before.planStartedAt : periodStart, planEndsAt: before.planEndsAt && before.planEndsAt > periodEnd ? before.planEndsAt : periodEnd };
      await tx.query("UPDATE tenants SET plan = $2, plan_status = $3, plan_started_at = $4, plan_ends_at = $5 WHERE id = $1", [tenantId, after.plan, after.planStatus, after.planStartedAt, after.planEndsAt]);
      const d = diff(before, after);
      if (d) await adminAudit(tx, actor, "subscription.update", "tenant", tenantId, c.name, d.before, { ...d.after, via: "payment" });
    }
    return id;
  });
}

export async function setPaymentStatus(db: Db, actor: Actor | undefined, id: string, raw: unknown): Promise<void> {
  const status = (raw as Record<string, unknown> | null)?.status;
  if (status !== "paid" && status !== "refunded") throw new AppError(422, "validation", ["status"]);
  await db.transaction(async (tx) => {
    const cur = await tx.query<{ status: string; tenant_name: string; amount_tl: string }>("SELECT status, tenant_name, amount_tl FROM platform_payments WHERE id = $1 FOR UPDATE", [id]);
    if (!cur.rows.length) throw new AppError(404, "not_found");
    await tx.query("UPDATE platform_payments SET status = $2 WHERE id = $1", [id, status]);
    if (cur.rows[0].status !== status) await adminAudit(tx, actor, status === "refunded" ? "payment.refund" : "payment.restore", "payment", id, `${cur.rows[0].tenant_name} · ${Number(cur.rows[0].amount_tl)} TL`, { status: cur.rows[0].status }, { status });
  });
}

export async function deletePayment(db: Db, actor: Actor | undefined, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.query<Record<string, unknown>>("DELETE FROM platform_payments WHERE id = $1 RETURNING *", [id]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    const p = toPayment(r.rows[0]);
    await adminAudit(tx, actor, "payment.delete", "payment", id, `${p.tenantName} · ${p.amountTl} TL`, p, null);
  });
}

// ---------- Komisyonlar ----------
export interface CommissionReport {
  rates: Array<{ packageId: string; name: string; pct: number }>;
  months: Array<{ month: string; amountTl: number; commissionTl: number; count: number }>;
  byPackage: Array<{ packageId: string; amountTl: number; commissionTl: number; count: number }>;
  totals: { amountTl: number; commissionTl: number; count: number };
}

export async function commissionReport(db: Db, year: number): Promise<CommissionReport> {
  return db.transaction(async (tx) => {
    const rates = await tx.query<Record<string, unknown>>("SELECT id, name, commission_pct::float8 AS pct FROM packages ORDER BY sort");
    const m = await tx.query<Record<string, unknown>>(
      `SELECT to_char(paid_on, 'YYYY-MM') AS month, sum(amount_tl)::float8 AS amount, sum(commission_tl)::float8 AS commission, count(*)::int AS n
       FROM platform_payments WHERE status = 'paid' AND extract(year FROM paid_on) = $1 GROUP BY 1 ORDER BY 1`, [year]);
    const p = await tx.query<Record<string, unknown>>(
      `SELECT package_id, sum(amount_tl)::float8 AS amount, sum(commission_tl)::float8 AS commission, count(*)::int AS n
       FROM platform_payments WHERE status = 'paid' AND extract(year FROM paid_on) = $1 GROUP BY 1`, [year]);
    const months = Array.from({ length: 12 }, (_, i) => {
      const key = `${year}-${String(i + 1).padStart(2, "0")}`;
      const x = m.rows.find((r) => r.month === key);
      return { month: key, amountTl: Number(x?.amount ?? 0), commissionTl: Number(x?.commission ?? 0), count: Number(x?.n ?? 0) };
    });
    const byPackage = p.rows.map((x) => ({ packageId: String(x.package_id), amountTl: Number(x.amount), commissionTl: Number(x.commission), count: Number(x.n) }));
    return {
      rates: rates.rows.map((x) => ({ packageId: String(x.id), name: String(x.name), pct: Number(x.pct) })),
      months, byPackage,
      totals: { amountTl: money(months.reduce((s, x) => s + x.amountTl, 0)), commissionTl: money(months.reduce((s, x) => s + x.commissionTl, 0)), count: months.reduce((s, x) => s + x.count, 0) },
    };
  });
}

export async function setCommissionRate(db: Db, actor: Actor | undefined, packageId: string, raw: unknown): Promise<void> {
  const pct = Number((raw as Record<string, unknown> | null)?.pct);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new AppError(422, "validation", ["pct"]);
  await db.transaction(async (tx) => {
    const cur = await tx.query<{ name: string; pct: number }>("SELECT name, commission_pct::float8 AS pct FROM packages WHERE id = $1 FOR UPDATE", [packageId]);
    if (!cur.rows.length) throw new AppError(404, "not_found");
    await tx.query("UPDATE packages SET commission_pct = $2 WHERE id = $1", [packageId, money(pct)]);
    if (Number(cur.rows[0].pct) !== money(pct)) await adminAudit(tx, actor, "commission.update", "package", packageId, cur.rows[0].name, { commissionPct: Number(cur.rows[0].pct) }, { commissionPct: money(pct) });
  });
}
