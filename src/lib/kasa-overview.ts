import { Db, withTenant } from "./db";

// Kasa özeti (Stitch "Gelir, Gider & Kasa"): ödeme yöntemine göre kasa bakiyesi, bu ay / geçen ay, 6 aylık nakit akışı,
// önümüzdeki 15 günde tahsil edilecek bakiyeler ve bu ayın gider kategori dağılımı. Yalnızca sahip görür.

export interface KasaOverview {
  balance: { total: number; nakit: number; kart: number; havale: number };
  month: { income: number; expense: number; prevIncome: number; prevExpense: number; incomeCount: number; depositCount: number; expenseCount: number };
  months: Array<{ key: string; label: string; income: number; expense: number }>;
  upcoming: Array<{ kind: "randevu" | "satis"; name: string; title: string; date: string; balance: number; phone: string }>;
  upcomingTotal: number;
  expenseCats: Array<{ category: string; total: number; share: number }>;
}

const round = (n: number) => Math.round(n * 100) / 100;
const TZ = "+03:00";

export async function getKasaOverview(db: Db, tenantId: string, now = new Date()): Promise<KasaOverview> {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(now);
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  const monthKey = (dy: number, dm: number) => { const d = new Date(Date.UTC(dy, dm - 1, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
  const keys = Array.from({ length: 6 }, (_, i) => monthKey(y, m - 5 + i));
  const from = new Date(`${keys[0]}-01T00:00:00${TZ}`).toISOString();
  const cur = keys[5];
  const in15 = new Date(now.getTime() + 15 * 86400000).toISOString();
  const LBL = new Intl.DateTimeFormat("tr-TR", { month: "short", timeZone: "UTC" });

  return withTenant(db, tenantId, async (tx) => {
    const bal = await tx.query<{ method: string; net: string }>(
      "SELECT method, sum(CASE WHEN kind = 'gelir' THEN amount_tl ELSE -amount_tl END)::text AS net FROM ledger_entries GROUP BY method",
    );
    const monthly = await tx.query<{ m: string; kind: string; total: string; n: number; deposits: number }>(
      `SELECT to_char(occurred_at AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM') AS m, kind, sum(amount_tl)::text AS total, count(*)::int AS n,
              count(*) FILTER (WHERE category IN ('Randevu ödemesi', 'Kapora'))::int AS deposits
       FROM ledger_entries WHERE occurred_at >= $1 GROUP BY 1, 2`,
      [from],
    );
    const up = await tx.query<Record<string, unknown>>(
      `SELECT 'randevu' AS kind, a.customer_name AS name, a.service_name AS title, a.starts_at AS at, a.customer_phone AS phone,
              (COALESCE(a.service_price_tl, s.price_tl, 0) + COALESCE((SELECT sum(qty * unit_price_tl) FROM appointment_items i WHERE i.appointment_id = a.id), 0)
               - COALESCE((SELECT sum(amount_tl) FROM appointment_payments p WHERE p.appointment_id = a.id), 0))::text AS bal
       FROM appointments a LEFT JOIN services s ON s.id = a.service_id
       WHERE a.status = 'onaylandi' AND a.starts_at >= now() AND a.starts_at < $1
       UNION ALL
       SELECT 'satis', COALESCE(NULLIF(cp.name, ''), 'Müşteri'), 'Satış bakiyesi', cs.created_at, cs.customer_phone,
              (COALESCE((SELECT sum(qty * unit_price_tl) FROM customer_sale_items i WHERE i.sale_id = cs.id), 0)
               - COALESCE((SELECT sum(amount_tl) FROM sale_payments p WHERE p.sale_id = cs.id), 0))::text
       FROM customer_sales cs LEFT JOIN customer_profiles cp ON cp.customer_phone = cs.customer_phone
       ORDER BY at LIMIT 200`,
      [in15],
    );
    const cats = await tx.query<{ category: string; total: string }>(
      `SELECT category, sum(amount_tl)::text AS total FROM ledger_entries
       WHERE kind = 'gider' AND occurred_at >= $1 GROUP BY category ORDER BY sum(amount_tl) DESC LIMIT 8`,
      [new Date(`${cur}-01T00:00:00${TZ}`).toISOString()],
    );

    const byMethod = { nakit: 0, kart: 0, havale: 0 } as Record<string, number>;
    for (const r of bal.rows) byMethod[r.method] = round(Number(r.net));
    const months = keys.map((k) => ({ key: k, label: LBL.format(new Date(`${k}-15T12:00:00Z`)), income: 0, expense: 0 }));
    let incomeCount = 0, depositCount = 0, expenseCount = 0;
    for (const r of monthly.rows) {
      const slot = months.find((x) => x.key === r.m);
      if (!slot) continue;
      if (r.kind === "gelir") { slot.income = round(Number(r.total)); if (r.m === cur) { incomeCount = r.n; depositCount = r.deposits; } }
      else { slot.expense = round(Number(r.total)); if (r.m === cur) expenseCount = r.n; }
    }
    const upcoming = up.rows
      .map((x) => ({ kind: x.kind as "randevu" | "satis", name: String(x.name), title: String(x.title), date: new Date(x.at as string).toISOString(), balance: round(Number(x.bal)), phone: String(x.phone) }))
      .filter((x) => x.balance > 0);
    const expTotal = cats.rows.reduce((s, r) => s + Number(r.total), 0);
    const curM = months[5], prevM = months[4];
    return {
      balance: { total: round(byMethod.nakit + byMethod.kart + byMethod.havale), nakit: byMethod.nakit, kart: byMethod.kart, havale: byMethod.havale },
      month: { income: curM.income, expense: curM.expense, prevIncome: prevM.income, prevExpense: prevM.expense, incomeCount, depositCount, expenseCount },
      months,
      upcoming: upcoming.slice(0, 6),
      upcomingTotal: round(upcoming.reduce((s, x) => s + x.balance, 0)),
      expenseCats: cats.rows.map((r) => ({ category: r.category, total: round(Number(r.total)), share: expTotal ? Number(r.total) / expTotal : 0 })),
    };
  });
}
