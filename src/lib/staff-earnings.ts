import { randomUUID } from "node:crypto";
import { Db, withTenant } from "./db";
import { AppError } from "./errors";
import { nextReceiptNo } from "./ledger";
import { periodBounds } from "./payroll";
import { audit } from "./service";

// Personel hakedişi (dönem = ay): maaş + (personele bağlı gelir × prim oranı); ödenenler otomatik maaş/prim
// kayıtları ile elle yapılan hakediş ödemelerinin toplamıdır. Kalan = hakediş − ödenen.

export interface EarningLine { date: string; description: string; amountTl: number }
export interface Payout { id: string; date: string; amountTl: number; method: string; note: string; source: "elle" | "maas" | "prim" }
export interface StaffEarnings {
  staffId: string; name: string; period: string;
  plan: { salaryTl: number; primPercent: number } | null;
  jobs: { total: number; done: number; noShow: number; cancelled: number };
  incomeTl: number; primTl: number; salaryTl: number; earnedTl: number; paidTl: number; balanceTl: number;
  income: EarningLine[]; payouts: Payout[];
}

const PERIOD = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const round = (n: number) => Math.round(n * 100) / 100;

export function currentPeriod(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(now).slice(0, 7);
}

export async function getStaffEarnings(db: Db, tenantId: string, staffId: string, period: string): Promise<StaffEarnings> {
  if (!PERIOD.test(period)) throw new AppError(422, "validation", ["period"]);
  const { from, to } = periodBounds(period);
  return withTenant(db, tenantId, async (tx) => {
    const s = await tx.query<Record<string, unknown>>(
      "SELECT s.id, s.name, p.monthly_salary_tl::text AS salary, p.prim_percent::text AS prim FROM staff s LEFT JOIN payroll_plans p ON p.staff_id = s.id WHERE s.id = $1",
      [staffId],
    );
    if (!s.rows.length) throw new AppError(404, "not_found");
    const row = s.rows[0];
    const plan = row.salary === null ? null : { salaryTl: Number(row.salary), primPercent: Number(row.prim) };
    const jobs = await tx.query<Record<string, number>>(
      `SELECT count(*) FILTER (WHERE status <> 'iptal')::int AS total, count(*) FILTER (WHERE status = 'tamamlandi')::int AS done,
              count(*) FILTER (WHERE status = 'gelmedi')::int AS no_show, count(*) FILTER (WHERE status = 'iptal')::int AS cancelled
       FROM appointments WHERE staff_id = $1 AND starts_at >= $2 AND starts_at < $3`,
      [staffId, from, to],
    );
    const inc = await tx.query<Record<string, unknown>>(
      "SELECT occurred_at, category, description, amount_tl::text AS amount FROM ledger_entries WHERE kind = 'gelir' AND staff_id = $1 AND occurred_at >= $2 AND occurred_at < $3 ORDER BY occurred_at",
      [staffId, from, to],
    );
    const runs = await tx.query<Record<string, unknown>>(
      "SELECT r.kind, r.amount_tl::text AS amount, COALESCE(l.occurred_at, r.created_at) AS at, COALESCE(l.method, 'havale') AS method FROM payroll_runs r LEFT JOIN ledger_entries l ON l.id = r.ledger_id WHERE r.staff_id = $1 AND r.period = $2 AND r.ledger_id IS NOT NULL",
      [staffId, period],
    );
    const manual = await tx.query<Record<string, unknown>>(
      "SELECT id, amount_tl::text AS amount, method, note, created_at FROM staff_payouts WHERE staff_id = $1 AND period = $2 ORDER BY created_at",
      [staffId, period],
    );
    const income: EarningLine[] = inc.rows.map((x) => ({ date: new Date(x.occurred_at as string).toISOString(), description: String(x.description || x.category), amountTl: Number(x.amount) }));
    const payouts: Payout[] = [
      ...runs.rows.map((x) => ({ id: `${x.kind}-${period}`, date: new Date(x.at as string).toISOString(), amountTl: Number(x.amount), method: String(x.method), note: x.kind === "maas" ? "Otomatik maaş ödemesi" : "Otomatik prim ödemesi", source: x.kind as "maas" | "prim" })),
      ...manual.rows.map((x) => ({ id: String(x.id), date: new Date(x.created_at as string).toISOString(), amountTl: Number(x.amount), method: String(x.method), note: String(x.note), source: "elle" as const })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    const incomeTl = round(income.reduce((a, x) => a + x.amountTl, 0));
    const primTl = plan ? round((incomeTl * plan.primPercent) / 100) : 0;
    const salaryTl = plan?.salaryTl ?? 0;
    const earnedTl = round(salaryTl + primTl);
    const paidTl = round(payouts.reduce((a, x) => a + x.amountTl, 0));
    const j = jobs.rows[0];
    return {
      staffId, name: String(row.name), period, plan,
      jobs: { total: Number(j.total), done: Number(j.done), noShow: Number(j.no_show), cancelled: Number(j.cancelled) },
      incomeTl, primTl, salaryTl, earnedTl, paidTl, balanceTl: round(earnedTl - paidTl), income, payouts,
    };
  });
}

// Elle hakediş ödemesi: kasaya personel adına gider yazar ve ödeme kaydı tutar.
export async function payStaff(db: Db, tenantId: string, staffId: string, raw: unknown, actor?: string): Promise<string> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const period = String(b.period ?? "");
  const amount = Math.round(Number(b.amountTl) * 100) / 100;
  const method = ["nakit", "kart", "havale"].includes(String(b.method)) ? String(b.method) : "havale";
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 200) : "";
  const bad: string[] = [];
  if (!PERIOD.test(period)) bad.push("period");
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) bad.push("amountTl");
  if (bad.length) throw new AppError(422, "validation", bad);
  const id = randomUUID();
  await withTenant(db, tenantId, async (tx) => {
    const s = await tx.query<{ name: string }>("SELECT name FROM staff WHERE id = $1", [staffId]);
    if (!s.rows.length) throw new AppError(404, "not_found");
    const ledgerId = randomUUID();
    const receipt = await nextReceiptNo(tx, tenantId);
    await tx.query(
      `INSERT INTO ledger_entries (id, tenant_id, kind, category, description, amount_tl, method, staff_id, occurred_at, receipt_no)
       VALUES ($1, $2, 'gider', 'Hakediş', $3, $4, $5, $6, now(), $7)`,
      [ledgerId, tenantId, `Hakediş ödemesi (${period})${note ? ` · ${note}` : ""}`.slice(0, 300), amount, method, staffId, receipt],
    );
    await tx.query(
      "INSERT INTO staff_payouts (id, tenant_id, staff_id, period, amount_tl, method, note, ledger_id, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
      [id, tenantId, staffId, period, amount, method, note, ledgerId, actor ?? null],
    );
    await audit(tx, tenantId, actor, "staff.payout", staffId, { period, amount });
  });
  return id;
}

// Hatalı ödeme kaydını geri alır (kasa kaydıyla birlikte).
export async function deletePayout(db: Db, tenantId: string, payoutId: string, actor?: string): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<{ ledger_id: string | null; staff_id: string }>("DELETE FROM staff_payouts WHERE id = $1 RETURNING ledger_id, staff_id", [payoutId]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    if (r.rows[0].ledger_id) await tx.query("DELETE FROM ledger_entries WHERE id = $1", [r.rows[0].ledger_id]);
    await audit(tx, tenantId, actor, "staff.payout.delete", r.rows[0].staff_id, {});
  });
}
