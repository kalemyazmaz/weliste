import { Db, withTenant } from "./db";

// Aylık paket performansı (Stitch "Mobil Hizmetler"): bu ay en çok tercih edilen paket ve ortalama randevu tutarı (geçen aya göre).
export interface ServicePerformance { month: string; top: { name: string; count: number } | null; avgTl: number | null; prevAvgTl: number | null }

export async function servicePerformance(db: Db, tenantId: string, now = new Date()): Promise<ServicePerformance> {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(now);
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  const start = (yy: number, mm: number) => new Date(Date.UTC(yy, mm - 1, 1) - 3 * 3600000).toISOString();
  const cur = start(y, m), next = start(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1), prev = start(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1);
  return withTenant(db, tenantId, async (tx) => {
    const top = await tx.query<{ name: string; n: number }>(
      `SELECT service_name AS name, count(*)::int AS n FROM appointments
       WHERE status <> 'iptal' AND starts_at >= $1 AND starts_at < $2 GROUP BY service_name ORDER BY n DESC, service_name LIMIT 1`,
      [cur, next],
    );
    const avg = await tx.query<{ cur: string | null; prev: string | null }>(
      `SELECT avg(v) FILTER (WHERE a.starts_at >= $2)::text AS cur, avg(v) FILTER (WHERE a.starts_at < $2)::text AS prev
       FROM (SELECT a.starts_at, COALESCE(a.service_price_tl, s.price_tl) AS v FROM appointments a LEFT JOIN services s ON s.id = a.service_id
             WHERE a.status <> 'iptal' AND a.starts_at >= $1 AND a.starts_at < $3) a WHERE v > 0`,
      [prev, cur, next],
    );
    const r = avg.rows[0];
    return {
      month: new Intl.DateTimeFormat("tr-TR", { month: "long", timeZone: "Europe/Istanbul" }).format(now),
      top: top.rows[0] ? { name: String(top.rows[0].name), count: Number(top.rows[0].n) } : null,
      avgTl: r?.cur ? Math.round(Number(r.cur)) : null,
      prevAvgTl: r?.prev ? Math.round(Number(r.prev)) : null,
    };
  });
}
