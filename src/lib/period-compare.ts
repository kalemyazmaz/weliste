import { Db, Queryable, withTenant } from "./db";
import type { Period } from "./reports";

// Dönem karşılaştırma: seçili dönem, hemen önceki eşit uzunluktaki dönem ve geçen yılın aynı dönemi.
// Tüm sektörlerde gelir / gider / randevu / müşteri; düğün salonunda ek olarak seans doluluğu ve teklif dönüşümü.
// Tarihler İstanbul günüdür; aralıklar [from, to) şeklindedir.

const TZ = "+03:00";
const startIso = (d: string) => new Date(`${d}T00:00:00${TZ}`).toISOString();
const r2 = (n: number) => Math.round(n * 100) / 100;

export function shiftYear(d: string, years: number): string {
  const x = new Date(`${d}T12:00:00Z`);
  const day = x.getUTCDate();
  x.setUTCFullYear(x.getUTCFullYear() + years);
  if (x.getUTCDate() !== day) x.setUTCDate(0); // 29 Şubat → 28 Şubat
  return x.toISOString().slice(0, 10);
}

export function shiftMonth(d: string, months: number): string {
  const x = new Date(`${d.slice(0, 7)}-01T12:00:00Z`);
  x.setUTCMonth(x.getUTCMonth() + months);
  return x.toISOString().slice(0, 10);
}

export interface Window { label: string; from: string; to: string }
export interface Metrics {
  income: number; expense: number; net: number; incomeCount: number; avgIncome: number;
  appts: number; completed: number; cancelled: number; newCustomers: number;
  venue?: { sold: number; capacity: number; occupancy: number; contractTl: number; offers: number; converted: number; conversion: number; cancelled: number; avgContract: number; guests: number };
}
export interface Comparison {
  windows: [Window, Window, Window];
  metrics: [Metrics, Metrics, Metrics];
  months: Array<{ month: number; thisYear: number; lastYear: number }>;
  year: number;
}

async function metrics(tx: Queryable, from: string, to: string, venue: boolean): Promise<Metrics> {
  const f = startIso(from), t = startIso(to);
  const l = (await tx.query<Record<string, string>>(
    `SELECT COALESCE(sum(amount_tl) FILTER (WHERE kind = 'gelir'), 0)::text AS inc, COALESCE(sum(amount_tl) FILTER (WHERE kind = 'gider'), 0)::text AS exp,
            count(*) FILTER (WHERE kind = 'gelir')::text AS n
     FROM ledger_entries WHERE occurred_at >= $1 AND occurred_at < $2`, [f, t])).rows[0];
  const a = (await tx.query<Record<string, string>>(
    `SELECT count(*) FILTER (WHERE status <> 'iptal')::text AS total, count(*) FILTER (WHERE status = 'tamamlandi')::text AS done, count(*) FILTER (WHERE status = 'iptal')::text AS cancelled
     FROM appointments WHERE starts_at >= $1 AND starts_at < $2`, [f, t])).rows[0];
  // Yeni müşteri: ilk kaydı (ilk randevu ya da müşteri kartı) bu dönemde olan telefonlar.
  const n = (await tx.query<{ n: string }>(
    `WITH firsts AS (
       SELECT phone, min(at) AS at FROM (
         SELECT customer_phone AS phone, created_at AS at FROM appointments
         UNION ALL SELECT customer_phone, created_at FROM customer_profiles
       ) x GROUP BY phone
     ) SELECT count(*)::text AS n FROM firsts WHERE at >= $1 AND at < $2`, [f, t])).rows[0];
  const income = Number(l.inc), expense = Number(l.exp), incomeCount = Number(l.n);
  const out: Metrics = {
    income, expense, net: r2(income - expense), incomeCount, avgIncome: incomeCount ? r2(income / incomeCount) : 0,
    appts: Number(a.total), completed: Number(a.done), cancelled: Number(a.cancelled), newCustomers: Number(n.n),
  };
  if (venue) {
    const v = (await tx.query<Record<string, string>>(
      `SELECT count(*) FILTER (WHERE status = 'aktif' AND stage <> 'teklif')::text AS sold,
              COALESCE(sum(price_tl) FILTER (WHERE status = 'aktif' AND stage <> 'teklif'), 0)::text AS contract,
              COALESCE(sum(guest_count) FILTER (WHERE status = 'aktif' AND stage <> 'teklif'), 0)::text AS guests,
              count(*) FILTER (WHERE status = 'iptal')::text AS cancelled
       FROM venue_sessions WHERE session_date >= $1::date AND session_date < $2::date`, [from, to])).rows[0];
    // Dönüşüm: bu dönemde oluşturulan kayıtlardan bugün kilitli (ön rezervasyon / kesin / tamamlandı) olanların oranı.
    const c = (await tx.query<Record<string, string>>(
      `SELECT count(*)::text AS created, count(*) FILTER (WHERE status = 'aktif' AND stage <> 'teklif')::text AS converted
       FROM venue_sessions WHERE created_at >= $1 AND created_at < $2`, [f, t])).rows[0];
    const halls = (await tx.query<{ n: string }>("SELECT GREATEST(count(*), 1)::text AS n FROM venue_halls WHERE active")).rows[0];
    const days = Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86400000);
    const capacity = days * 2 * Number(halls.n);
    const sold = Number(v.sold), created = Number(c.created), converted = Number(c.converted), contractTl = Number(v.contract);
    out.venue = {
      sold, capacity, occupancy: capacity ? r2((sold / capacity) * 100) : 0, contractTl, offers: created, converted,
      conversion: created ? r2((converted / created) * 100) : 0, cancelled: Number(v.cancelled), avgContract: sold ? r2(contractTl / sold) : 0, guests: Number(v.guests),
    };
  }
  return out;
}

export async function getComparison(db: Db, tenantId: string, p: Period, venue: boolean): Promise<Comparison> {
  const windows: [Window, Window, Window] = [
    { label: "Bu dönem", from: p.from, to: p.to },
    // "Bu ay" seçiliyken önceki dönem bir önceki takvim ayıdır; diğerlerinde eşit uzunluktaki hemen önceki dönem.
    p.donem === "ay"
      ? { label: "Önceki ay", from: shiftMonth(p.from, -1), to: p.from }
      : { label: "Önceki dönem", from: p.prevFrom, to: p.prevTo },
    { label: "Geçen yıl aynı dönem", from: shiftYear(p.from, -1), to: shiftYear(p.to, -1) },
  ];
  const year = Number(p.from.slice(0, 4));
  return withTenant(db, tenantId, async (tx) => {
    const m = [await metrics(tx, windows[0].from, windows[0].to, venue), await metrics(tx, windows[1].from, windows[1].to, venue), await metrics(tx, windows[2].from, windows[2].to, venue)] as [Metrics, Metrics, Metrics];
    const mo = await tx.query<{ y: number; m: number; t: string }>(
      `SELECT extract(year FROM occurred_at AT TIME ZONE 'Europe/Istanbul')::int AS y, extract(month FROM occurred_at AT TIME ZONE 'Europe/Istanbul')::int AS m, sum(amount_tl)::text AS t
       FROM ledger_entries WHERE kind = 'gelir' AND occurred_at >= $1 AND occurred_at < $2 GROUP BY 1, 2`,
      [startIso(`${year - 1}-01-01`), startIso(`${year + 1}-01-01`)],
    );
    const months = Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      thisYear: Number(mo.rows.find((r) => r.y === year && r.m === i + 1)?.t ?? 0),
      lastYear: Number(mo.rows.find((r) => r.y === year - 1 && r.m === i + 1)?.t ?? 0),
    }));
    return { windows, metrics: m, months, year };
  });
}

// Yüzde değişim; karşılaştırılan değer sıfırsa null (gösterimde "—").
export function change(cur: number, prev: number): number | null {
  if (!prev) return null;
  return Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
}
