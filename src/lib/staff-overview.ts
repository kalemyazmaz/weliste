import { Db, withTenant } from "./db";

// Personel özeti (Stitch "Personel & Ekip Yönetimi"): bu ayki görevler, sıradaki iş, ödeme planı, bu ay ödenen ve getirilen gelir.
// Para bilgileri yalnızca sahip için hesaplanır (money=false iken sıfır döner).

export interface StaffOverviewRow {
  id: string; name: string; role: string; userId: string | null; active: boolean;
  color: string; viewAll: boolean; finance: boolean; hidePhones: boolean; photo: string | null; online: boolean; phone: string; email: string;
  monthTotal: number; monthDone: number; weekTotal: number;
  next: { customer: string; service: string; startsAt: string } | null;
  plan: { salaryTl: number; primPercent: number } | null;
  paidTl: number; incomeTl: number;
}
export interface StaffSummary { total: number; active: number; linked: number; weekAppts: number; monthPaid: number; monthIncome: number }

export async function getStaffOverview(db: Db, tenantId: string, money: boolean, now = new Date()): Promise<{ rows: StaffOverviewRow[]; summary: StaffSummary }> {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(now);
  const mStart = new Date(`${today.slice(0, 7)}-01T00:00:00+03:00`);
  const mEnd = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 1) - 3 * 3600000);
  const wd = (new Date(`${today}T12:00:00+03:00`).getUTCDay() + 6) % 7;
  const wStart = new Date(new Date(`${today}T00:00:00+03:00`).getTime() - wd * 86400000);
  const wEnd = new Date(wStart.getTime() + 7 * 86400000);
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<Record<string, unknown>>(
      `SELECT s.id, s.name, s.role, s.user_id, s.active, s.color, s.view_all, s.finance, s.hide_phones, s.photo, s.phone, s.email,
              COALESCE((SELECT u.last_seen_at > now() - interval '5 minutes' FROM users u WHERE u.id = s.user_id), false) AS online,
              count(a.id) FILTER (WHERE a.status <> 'iptal' AND a.starts_at >= $1 AND a.starts_at < $2)::int AS m_total,
              count(a.id) FILTER (WHERE a.status = 'tamamlandi' AND a.starts_at >= $1 AND a.starts_at < $2)::int AS m_done,
              count(a.id) FILTER (WHERE a.status <> 'iptal' AND a.starts_at >= $3 AND a.starts_at < $4)::int AS w_total,
              p.monthly_salary_tl::text AS salary, p.prim_percent::text AS prim, p.active AS plan_active
       FROM staff s LEFT JOIN appointments a ON a.staff_id = s.id LEFT JOIN payroll_plans p ON p.staff_id = s.id
       GROUP BY s.id, s.name, s.role, s.user_id, s.active, s.color, s.view_all, s.finance, s.hide_phones, s.photo, s.phone, s.email, s.created_at, p.monthly_salary_tl, p.prim_percent, p.active
       ORDER BY s.active DESC, s.created_at`,
      [mStart.toISOString(), mEnd.toISOString(), wStart.toISOString(), wEnd.toISOString()],
    );
    const nx = await tx.query<Record<string, unknown>>(
      `SELECT DISTINCT ON (staff_id) staff_id, customer_name, service_name, starts_at FROM appointments
       WHERE status = 'onaylandi' AND starts_at > now() AND staff_id IS NOT NULL ORDER BY staff_id, starts_at`,
    );
    const led = money
      ? await tx.query<{ staff_id: string; kind: string; t: string }>(
          "SELECT staff_id, kind, sum(amount_tl)::text AS t FROM ledger_entries WHERE staff_id IS NOT NULL AND occurred_at >= $1 AND occurred_at < $2 GROUP BY staff_id, kind",
          [mStart.toISOString(), mEnd.toISOString()],
        )
      : { rows: [] as Array<{ staff_id: string; kind: string; t: string }> };
    const nextBy = new Map(nx.rows.map((x) => [String(x.staff_id), { customer: String(x.customer_name), service: String(x.service_name), startsAt: new Date(x.starts_at as string).toISOString() }]));
    const sum = (id: string, kind: string) => Number(led.rows.find((x) => x.staff_id === id && x.kind === kind)?.t ?? 0);
    const rows: StaffOverviewRow[] = r.rows.map((x) => {
      const id = String(x.id);
      return {
        id, name: String(x.name), role: String(x.role), userId: x.user_id ? String(x.user_id) : null, active: Boolean(x.active), color: String(x.color ?? ""), viewAll: Boolean(x.view_all), finance: Boolean(x.finance), hidePhones: Boolean(x.hide_phones), photo: x.photo ? String(x.photo) : null, online: Boolean(x.online), phone: String(x.phone ?? ""), email: String(x.email ?? ""),
        monthTotal: Number(x.m_total), monthDone: Number(x.m_done), weekTotal: Number(x.w_total),
        next: nextBy.get(id) ?? null,
        plan: money && x.salary !== null && x.plan_active !== false ? { salaryTl: Number(x.salary), primPercent: Number(x.prim) } : null,
        paidTl: money ? sum(id, "gider") : 0, incomeTl: money ? sum(id, "gelir") : 0,
      };
    });
    return {
      rows,
      summary: {
        total: rows.length, active: rows.filter((x) => x.active).length, linked: rows.filter((x) => x.userId).length,
        weekAppts: rows.reduce((a, x) => a + x.weekTotal, 0),
        monthPaid: rows.reduce((a, x) => a + x.paidTl, 0), monthIncome: rows.reduce((a, x) => a + x.incomeTl, 0),
      },
    };
  });
}
