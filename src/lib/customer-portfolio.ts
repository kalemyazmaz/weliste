import { Db, withTenant } from "./db";
import { listCustomers, type CustomerRow } from "./customers";
import { ALL_SCOPE, Scope, scopeArgs } from "./scope";

// Müşteri portföyü: müşteri listesine sıradaki randevu, ödeme ilerlemesi, açık bakiye ve sözleşme durumu eklenir.
// Kapsam: üye yalnızca kendi randevularındaki müşterileri ve bu randevuların tutarlarını görür.

export interface PortfolioRow extends CustomerRow {
  nextService: string | null;
  billedTl: number;      // açık kalemlerin (onaylı randevu + satış) toplamı
  paidTl: number;        // bu kalemlere yapılan ödemeler
  balanceTl: number;     // açık bakiye
  lifetimeTl: number;    // kasaya giren toplam ödeme
  contract: "taslak" | "imzalandi" | null;
  eventDate: string | null; // düğün / etkinlik tarihi (profil)
  tags: string[];
}
export interface PortfolioSummary { customers: number; activeContracts: number; signedContracts: number; balanceTl: number; withBalance: number; monthAppts: number; weekAppts: number }

const round = (n: number) => Math.round(n * 100) / 100;

export async function getPortfolio(db: Db, tenantId: string, scope: Scope = ALL_SCOPE, now = new Date()): Promise<{ rows: PortfolioRow[]; summary: PortfolioSummary }> {
  const base = await listCustomers(db, tenantId, scope);
  const [all, staff] = scopeArgs(scope);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(now);
  const monthStart = new Date(`${today.slice(0, 7)}-01T00:00:00+03:00`);
  const monthEnd = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 1) - 3 * 3600000);
  const wd = (new Date(`${today}T12:00:00+03:00`).getUTCDay() + 6) % 7;
  const weekStart = new Date(new Date(`${today}T00:00:00+03:00`).getTime() - wd * 86400000);
  const weekEnd = new Date(weekStart.getTime() + 7 * 86400000);

  return withTenant(db, tenantId, async (tx) => {
    const next = await tx.query<{ phone: string; service: string }>(
      `SELECT DISTINCT ON (customer_phone) customer_phone AS phone, service_name AS service FROM appointments
       WHERE status = 'onaylandi' AND starts_at > now() AND ($1::boolean OR staff_id = $2) ORDER BY customer_phone, starts_at`,
      [all, staff],
    );
    const open = await tx.query<{ phone: string; total: string; paid: string }>(
      `WITH a AS (
         SELECT a.customer_phone AS phone,
                COALESCE(a.service_price_tl, s.price_tl, 0) + COALESCE((SELECT sum(qty * unit_price_tl) FROM appointment_items i WHERE i.appointment_id = a.id), 0) AS total,
                COALESCE((SELECT sum(amount_tl) FROM appointment_payments p WHERE p.appointment_id = a.id), 0) AS paid
         FROM appointments a LEFT JOIN services s ON s.id = a.service_id
         WHERE a.status = 'onaylandi' AND ($1::boolean OR a.staff_id = $2)
         UNION ALL
         SELECT cs.customer_phone, COALESCE((SELECT sum(qty * unit_price_tl) FROM customer_sale_items i WHERE i.sale_id = cs.id), 0),
                COALESCE((SELECT sum(amount_tl) FROM sale_payments p WHERE p.sale_id = cs.id), 0)
         FROM customer_sales cs WHERE ($1::boolean OR cs.staff_id = $2)
         UNION ALL
         SELECT v.customer_phone, v.price_tl, COALESCE((SELECT sum(amount_tl) FROM ledger_entries l WHERE l.venue_session_id = v.id AND l.kind = 'gelir'), 0)
         FROM venue_sessions v WHERE v.customer_phone IS NOT NULL AND v.status = 'aktif' AND v.stage <> 'teklif' AND $1::boolean
       )
       SELECT phone, sum(total)::text AS total, sum(LEAST(paid, total))::text AS paid FROM a GROUP BY phone`,
      [all, staff],
    );
    const life = all
      ? await tx.query<{ phone: string; t: string }>("SELECT customer_phone AS phone, sum(amount_tl)::text AS t FROM ledger_entries WHERE kind = 'gelir' AND customer_phone IS NOT NULL GROUP BY customer_phone")
      : { rows: [] as Array<{ phone: string; t: string }> };
    const con = await tx.query<{ phone: string; status: string }>(
      "SELECT DISTINCT ON (customer_phone) customer_phone AS phone, status FROM customer_contracts WHERE status <> 'iptal' ORDER BY customer_phone, (status = 'imzalandi') DESC, updated_at DESC",
    );
    const counts = await tx.query<{ m: number; w: number }>(
      `SELECT count(*) FILTER (WHERE starts_at >= $3 AND starts_at < $4)::int AS m, count(*) FILTER (WHERE starts_at >= $5 AND starts_at < $6)::int AS w
       FROM appointments WHERE status <> 'iptal' AND ($1::boolean OR staff_id = $2)`,
      [all, staff, monthStart.toISOString(), monthEnd.toISOString(), weekStart.toISOString(), weekEnd.toISOString()],
    );
    const ev = await tx.query<{ phone: string; d: string | null; tags: string[] }>("SELECT customer_phone AS phone, event_date::text AS d, tags FROM customer_profiles WHERE event_date IS NOT NULL OR cardinality(tags) > 0");
    const evBy = new Map(ev.rows.map((r) => [r.phone, r]));
    const nextBy = new Map(next.rows.map((r) => [r.phone, r.service]));
    const openBy = new Map(open.rows.map((r) => [r.phone, { total: Number(r.total), paid: Number(r.paid) }]));
    const lifeBy = new Map(life.rows.map((r) => [r.phone, Number(r.t)]));
    const conBy = new Map(con.rows.map((r) => [r.phone, r.status as "taslak" | "imzalandi"]));
    const visible = new Set(base.map((c) => c.phone));
    const rows: PortfolioRow[] = base.map((c) => {
      const o = openBy.get(c.phone) ?? { total: 0, paid: 0 };
      return {
        ...c,
        nextService: nextBy.get(c.phone) ?? null,
        billedTl: round(o.total), paidTl: round(o.paid), balanceTl: round(Math.max(0, o.total - o.paid)),
        lifetimeTl: round(lifeBy.get(c.phone) ?? 0),
        contract: conBy.get(c.phone) ?? null,
        eventDate: evBy.get(c.phone)?.d ?? null,
        tags: evBy.get(c.phone)?.tags ?? [],
      };
    });
    const contracts = [...conBy.entries()].filter(([p]) => visible.has(p));
    return {
      rows,
      summary: {
        customers: rows.length,
        activeContracts: contracts.length,
        signedContracts: contracts.filter(([, s]) => s === "imzalandi").length,
        balanceTl: round(rows.reduce((s, r) => s + r.balanceTl, 0)),
        withBalance: rows.filter((r) => r.balanceTl > 0).length,
        monthAppts: counts.rows[0].m,
        weekAppts: counts.rows[0].w,
      },
    };
  });
}
