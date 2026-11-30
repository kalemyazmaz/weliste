import { Db, withTenant } from "./db";
import { AppError } from "./errors";

// Raporlar: seçilen dönemde gelir/gider, randevular, personel ve müşteriler. Tarihler İstanbul günüdür.
// Dönem [from, to) aralığıdır; "to" hariçtir. Önceki dönem aynı uzunlukta, hemen öncesidir.

const TZ = "+03:00";
const DAY_MS = 86400000;
const KEY = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Istanbul" });
const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T12:00:00Z`).getTime()) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;
export const addDays = (d: string, n: number) => KEY.format(new Date(new Date(`${d}T12:00:00${TZ}`).getTime() + n * DAY_MS));
const startIso = (d: string) => new Date(`${d}T00:00:00${TZ}`).toISOString();
const round = (n: number) => Math.round(n * 100) / 100;

export type Donem = "bugun" | "hafta" | "ay" | "3ay" | "ozel";
export const DONEMLER: Array<{ key: Donem; label: string }> = [
  { key: "bugun", label: "Bugün" }, { key: "hafta", label: "Bu hafta" }, { key: "ay", label: "Bu ay" }, { key: "3ay", label: "Son 3 ay" }, { key: "ozel", label: "Özel" },
];

export interface Period { donem: Donem; from: string; to: string; days: number; prevFrom: string; prevTo: string; lastDay: string }

// Dönem çözümü. Özel aralıkta bitiş günü dahildir; en fazla 366 gün.
export function parsePeriod(donem: unknown, bas: unknown, bit: unknown, now = new Date()): Period {
  const today = KEY.format(now);
  let d: Donem = (["bugun", "hafta", "ay", "3ay", "ozel"] as const).includes(donem as Donem) ? (donem as Donem) : "ay";
  let from: string, to: string;
  if (d === "bugun") { from = today; to = addDays(today, 1); }
  else if (d === "hafta") { const wd = (new Date(`${today}T12:00:00${TZ}`).getUTCDay() + 6) % 7; from = addDays(today, -wd); to = addDays(from, 7); }
  else if (d === "3ay") { from = addDays(today, -89); to = addDays(today, 1); }
  else if (d === "ozel" && isDate(bas) && isDate(bit) && bas <= bit) { from = bas; to = addDays(bit, 1); }
  else { d = d === "ozel" ? "ay" : d; from = `${today.slice(0, 7)}-01`; const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)); to = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`; }
  const days = Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / DAY_MS);
  if (days < 1 || days > 366) throw new AppError(422, "validation", ["period"]);
  return { donem: d, from, to, days, prevFrom: addDays(from, -days), prevTo: from, lastDay: addDays(to, -1) };
}

export interface Report {
  period: Period;
  money: { income: number; expense: number; net: number; prevIncome: number; prevExpense: number; serviceIncome: number; saleIncome: number; otherIncome: number; activeDays: number; dailyAvg: number };
  series: Array<{ key: string; label: string; income: number; expense: number }>;
  categories: Array<{ kind: "gelir" | "gider"; category: string; count: number; total: number }>;
  appts: { total: number; completed: number; noShow: number; cancelled: number; upcoming: number; completedValue: number; missedValue: number; avgValue: number; noShowRate: number };
  services: Array<{ name: string; count: number; completed: number; value: number }>;
  staff: Array<{ id: string | null; name: string; total: number; completed: number; noShow: number; value: number; income: number }>;
  customers: { active: number; newCount: number; returning: number; openBalance: number; top: Array<{ phone: string; name: string; visits: number; paid: number }> };
}

export async function getReport(db: Db, tenantId: string, p: Period): Promise<Report> {
  const [f, t, pf, pt] = [startIso(p.from), startIso(p.to), startIso(p.prevFrom), startIso(p.prevTo)];
  return withTenant(db, tenantId, async (tx) => {
    const sums = await tx.query<Record<string, string>>(
      `SELECT
         COALESCE(sum(amount_tl) FILTER (WHERE kind = 'gelir' AND occurred_at >= $1 AND occurred_at < $2), 0)::text AS income,
         COALESCE(sum(amount_tl) FILTER (WHERE kind = 'gider' AND occurred_at >= $1 AND occurred_at < $2), 0)::text AS expense,
         COALESCE(sum(amount_tl) FILTER (WHERE kind = 'gelir' AND occurred_at >= $3 AND occurred_at < $4), 0)::text AS prev_income,
         COALESCE(sum(amount_tl) FILTER (WHERE kind = 'gider' AND occurred_at >= $3 AND occurred_at < $4), 0)::text AS prev_expense,
         COALESCE(sum(amount_tl) FILTER (WHERE kind = 'gelir' AND occurred_at >= $1 AND occurred_at < $2 AND (appointment_id IS NOT NULL OR category = 'Randevu ödemesi')), 0)::text AS service_income,
         COALESCE(sum(amount_tl) FILTER (WHERE kind = 'gelir' AND occurred_at >= $1 AND occurred_at < $2 AND category = 'Satış'), 0)::text AS sale_income,
         count(DISTINCT (occurred_at AT TIME ZONE 'Europe/Istanbul')::date) FILTER (WHERE kind = 'gelir' AND occurred_at >= $1 AND occurred_at < $2)::text AS active_days
       FROM ledger_entries WHERE occurred_at >= LEAST($1::timestamptz, $3::timestamptz) AND occurred_at < GREATEST($2::timestamptz, $4::timestamptz)`,
      [f, t, pf, pt],
    );
    const s = sums.rows[0];
    const income = Number(s.income), expense = Number(s.expense), serviceIncome = Number(s.service_income), saleIncome = Number(s.sale_income);
    const activeDays = Number(s.active_days);

    // Günlük seri; 62 günden uzun dönemde haftalık (pazartesi başlangıçlı).
    const weekly = p.days > 62;
    const daily = await tx.query<{ d: string; kind: string; total: string }>(
      `SELECT to_char((occurred_at AT TIME ZONE 'Europe/Istanbul')::date, 'YYYY-MM-DD') AS d, kind, sum(amount_tl)::text AS total
       FROM ledger_entries WHERE occurred_at >= $1 AND occurred_at < $2 GROUP BY 1, 2`,
      [f, t],
    );
    const series: Report["series"] = [];
    const DM = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" });
    for (let d = p.from; d < p.to; d = addDays(d, weekly ? 7 : 1)) series.push({ key: d, label: DM.format(new Date(`${d}T12:00:00Z`)), income: 0, expense: 0 });
    for (const r of daily.rows) {
      const idx = weekly ? Math.floor((new Date(`${r.d}T12:00:00Z`).getTime() - new Date(`${p.from}T12:00:00Z`).getTime()) / (7 * DAY_MS)) : series.findIndex((x) => x.key === r.d);
      const slot = series[idx];
      if (slot) slot[r.kind === "gelir" ? "income" : "expense"] = round(slot[r.kind === "gelir" ? "income" : "expense"] + Number(r.total));
    }

    const cats = await tx.query<Record<string, string>>(
      `SELECT kind, category, count(*)::text AS n, sum(amount_tl)::text AS total FROM ledger_entries
       WHERE occurred_at >= $1 AND occurred_at < $2 GROUP BY kind, category ORDER BY kind, sum(amount_tl) DESC LIMIT 60`,
      [f, t],
    );

    const valueSql = `(COALESCE(a.service_price_tl, sv.price_tl, 0) + COALESCE((SELECT sum(qty * unit_price_tl) FROM appointment_items i WHERE i.appointment_id = a.id), 0))`;
    const ap = await tx.query<Record<string, string>>(
      `SELECT count(*)::text AS total,
              count(*) FILTER (WHERE a.status = 'tamamlandi')::text AS completed,
              count(*) FILTER (WHERE a.status = 'gelmedi')::text AS no_show,
              count(*) FILTER (WHERE a.status = 'iptal')::text AS cancelled,
              count(*) FILTER (WHERE a.status = 'onaylandi')::text AS upcoming,
              COALESCE(sum(${valueSql}) FILTER (WHERE a.status = 'tamamlandi'), 0)::text AS completed_value,
              COALESCE(sum(${valueSql}) FILTER (WHERE a.status IN ('gelmedi', 'iptal')), 0)::text AS missed_value
       FROM appointments a LEFT JOIN services sv ON sv.id = a.service_id WHERE a.starts_at >= $1 AND a.starts_at < $2`,
      [f, t],
    );
    const a = ap.rows[0];
    const completed = Number(a.completed), noShow = Number(a.no_show), completedValue = Number(a.completed_value);

    const svc = await tx.query<Record<string, string>>(
      `SELECT a.service_name AS name, count(*)::text AS n, count(*) FILTER (WHERE a.status = 'tamamlandi')::text AS done,
              COALESCE(sum(${valueSql}) FILTER (WHERE a.status = 'tamamlandi'), 0)::text AS value
       FROM appointments a LEFT JOIN services sv ON sv.id = a.service_id
       WHERE a.starts_at >= $1 AND a.starts_at < $2 AND a.status <> 'iptal' GROUP BY a.service_name ORDER BY count(*) DESC LIMIT 15`,
      [f, t],
    );

    const st = await tx.query<Record<string, string | null>>(
      `WITH ap AS (
         SELECT a.staff_id, count(*) FILTER (WHERE a.status <> 'iptal') AS total, count(*) FILTER (WHERE a.status = 'tamamlandi') AS done,
                count(*) FILTER (WHERE a.status = 'gelmedi') AS no_show, COALESCE(sum(${valueSql}) FILTER (WHERE a.status = 'tamamlandi'), 0) AS value
         FROM appointments a LEFT JOIN services sv ON sv.id = a.service_id WHERE a.starts_at >= $1 AND a.starts_at < $2 GROUP BY a.staff_id
       ), inc AS (
         SELECT staff_id, sum(amount_tl) AS income FROM ledger_entries WHERE kind = 'gelir' AND occurred_at >= $1 AND occurred_at < $2 GROUP BY staff_id
       )
       SELECT s.id, s.name, COALESCE(ap.total, 0)::text AS total, COALESCE(ap.done, 0)::text AS done, COALESCE(ap.no_show, 0)::text AS no_show,
              COALESCE(ap.value, 0)::text AS value, COALESCE(inc.income, 0)::text AS income
       FROM staff s LEFT JOIN ap ON ap.staff_id = s.id LEFT JOIN inc ON inc.staff_id = s.id
       UNION ALL
       SELECT NULL, 'Atanmamış', COALESCE(ap.total, 0)::text, COALESCE(ap.done, 0)::text, COALESCE(ap.no_show, 0)::text, COALESCE(ap.value, 0)::text,
              COALESCE((SELECT income FROM inc WHERE staff_id IS NULL), 0)::text
       FROM (SELECT 1) x LEFT JOIN ap ON ap.staff_id IS NULL`,
      [f, t],
    );

    const cu = await tx.query<Record<string, string>>(
      `WITH inp AS (SELECT DISTINCT customer_phone FROM appointments WHERE starts_at >= $1 AND starts_at < $2 AND status <> 'iptal'),
            first AS (SELECT customer_phone, min(starts_at) AS first_at FROM appointments WHERE status <> 'iptal' GROUP BY customer_phone)
       SELECT count(*)::text AS active,
              count(*) FILTER (WHERE first.first_at >= $1)::text AS new_count,
              count(*) FILTER (WHERE first.first_at < $1)::text AS returning
       FROM inp JOIN first USING (customer_phone)`,
      [f, t],
    );
    const top = await tx.query<Record<string, string>>(
      `WITH paid AS (SELECT customer_phone, sum(amount_tl) AS paid FROM ledger_entries WHERE kind = 'gelir' AND customer_phone IS NOT NULL AND occurred_at >= $1 AND occurred_at < $2 GROUP BY customer_phone),
            visits AS (SELECT customer_phone, count(*) AS n, (array_agg(customer_name ORDER BY starts_at DESC))[1] AS name FROM appointments WHERE starts_at >= $1 AND starts_at < $2 AND status <> 'iptal' GROUP BY customer_phone)
       SELECT COALESCE(paid.customer_phone, visits.customer_phone) AS phone,
              COALESCE(NULLIF(cp.name, ''), visits.name, '') AS name, COALESCE(visits.n, 0)::text AS visits, COALESCE(paid.paid, 0)::text AS paid
       FROM paid FULL JOIN visits ON visits.customer_phone = paid.customer_phone
       LEFT JOIN customer_profiles cp ON cp.customer_phone = COALESCE(paid.customer_phone, visits.customer_phone)
       ORDER BY COALESCE(paid.paid, 0) DESC, COALESCE(visits.n, 0) DESC LIMIT 10`,
      [f, t],
    );
    const bal = await tx.query<{ b: string }>(
      `SELECT (COALESCE((SELECT sum(${valueSql} - COALESCE((SELECT sum(amount_tl) FROM appointment_payments p WHERE p.appointment_id = a.id), 0))
                         FROM appointments a LEFT JOIN services sv ON sv.id = a.service_id WHERE a.status = 'onaylandi'), 0)
             + COALESCE((SELECT sum((SELECT COALESCE(sum(qty * unit_price_tl), 0) FROM customer_sale_items i WHERE i.sale_id = cs.id)
                                  - (SELECT COALESCE(sum(amount_tl), 0) FROM sale_payments p WHERE p.sale_id = cs.id)) FROM customer_sales cs), 0))::text AS b`,
    );

    return {
      period: p,
      money: {
        income, expense, net: round(income - expense), prevIncome: Number(s.prev_income), prevExpense: Number(s.prev_expense),
        serviceIncome, saleIncome, otherIncome: round(income - serviceIncome - saleIncome), activeDays, dailyAvg: round(income / p.days),
      },
      series,
      categories: cats.rows.map((r) => ({ kind: r.kind as "gelir" | "gider", category: r.category, count: Number(r.n), total: Number(r.total) })),
      appts: {
        total: Number(a.total), completed, noShow, cancelled: Number(a.cancelled), upcoming: Number(a.upcoming), completedValue,
        missedValue: Number(a.missed_value), avgValue: completed ? round(completedValue / completed) : 0, noShowRate: completed + noShow ? noShow / (completed + noShow) : 0,
      },
      services: svc.rows.map((r) => ({ name: r.name, count: Number(r.n), completed: Number(r.done), value: Number(r.value) })),
      staff: st.rows
        .map((r) => ({ id: r.id, name: String(r.name), total: Number(r.total), completed: Number(r.done), noShow: Number(r.no_show), value: Number(r.value), income: Number(r.income) }))
        .filter((r) => r.id !== null || r.total > 0 || r.income > 0),
      customers: {
        active: Number(cu.rows[0].active), newCount: Number(cu.rows[0].new_count), returning: Number(cu.rows[0].returning), openBalance: Math.max(0, round(Number(bal.rows[0].b))),
        top: top.rows.map((r) => ({ phone: r.phone, name: r.name, visits: Number(r.visits), paid: Number(r.paid) })),
      },
    };
  });
}

// Dışa aktarma için ayrıntılı satırlar.
export async function getReportRows(db: Db, tenantId: string, p: Period) {
  const [f, t] = [startIso(p.from), startIso(p.to)];
  return withTenant(db, tenantId, async (tx) => {
    const appts = await tx.query<Record<string, unknown>>(
      `SELECT a.starts_at, a.ends_at, a.customer_name, a.customer_phone, a.service_name, s.name AS staff, a.status, a.note,
              (COALESCE(a.service_price_tl, sv.price_tl, 0) + COALESCE((SELECT sum(qty * unit_price_tl) FROM appointment_items i WHERE i.appointment_id = a.id), 0))::text AS total,
              COALESCE((SELECT sum(amount_tl) FROM appointment_payments p WHERE p.appointment_id = a.id), 0)::text AS paid
       FROM appointments a LEFT JOIN staff s ON s.id = a.staff_id LEFT JOIN services sv ON sv.id = a.service_id
       WHERE a.starts_at >= $1 AND a.starts_at < $2 ORDER BY a.starts_at LIMIT 20000`,
      [f, t],
    );
    const ledger = await tx.query<Record<string, unknown>>(
      `SELECT e.occurred_at, e.receipt_no, e.kind, e.category, e.description, e.amount_tl::text AS amount, e.method, s.name AS staff, e.customer_phone
       FROM ledger_entries e LEFT JOIN staff s ON s.id = e.staff_id WHERE e.occurred_at >= $1 AND e.occurred_at < $2 ORDER BY e.occurred_at LIMIT 20000`,
      [f, t],
    );
    const customers = await tx.query<Record<string, unknown>>(
      `WITH all_phones AS (SELECT customer_phone FROM customer_profiles UNION SELECT customer_phone FROM appointments)
       SELECT ap.customer_phone AS phone, COALESCE(NULLIF(cp.name, ''), (SELECT customer_name FROM appointments x WHERE x.customer_phone = ap.customer_phone ORDER BY starts_at DESC LIMIT 1), '') AS name,
              COALESCE(cp.email, '') AS email, cp.birth_date::text AS birth_date,
              (SELECT count(*) FROM appointments x WHERE x.customer_phone = ap.customer_phone AND x.status <> 'iptal')::int AS visits,
              (SELECT max(starts_at) FROM appointments x WHERE x.customer_phone = ap.customer_phone AND x.status <> 'iptal') AS last_at,
              COALESCE((SELECT sum(amount_tl) FROM ledger_entries l WHERE l.kind = 'gelir' AND l.customer_phone = ap.customer_phone AND l.occurred_at >= $1 AND l.occurred_at < $2), 0)::text AS paid
       FROM all_phones ap LEFT JOIN customer_profiles cp ON cp.customer_phone = ap.customer_phone ORDER BY name LIMIT 20000`,
      [f, t],
    );
    const staff = await tx.query<Record<string, unknown>>("SELECT name, role, active FROM staff ORDER BY created_at");
    return { appts: appts.rows, ledger: ledger.rows, customers: customers.rows, staff: staff.rows };
  });
}
