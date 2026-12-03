import { Db, withTenant } from "./db";
import { TZ } from "./appointments";
import { moduleAppliesTo, type Modules } from "./module-catalog";
import { Scope, scopeArgs } from "./scope";

// Panel özeti: selamlama, bugünkü ve yaklaşan randevular, gelir/gider, sektöre özel kartlar.
// Para bilgileri yalnızca sahip ve kasa modülü açıkken hesaplanır.

const DAY_MS = 86400000;
const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Istanbul" }).format(d);
const istanbulHour = (d: Date) => Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Europe/Istanbul" }).format(d));

// Saat dilimi İstanbul: 05–11 günaydın, 11–18 merhaba, diğer saatler iyi akşamlar.
export function greeting(now = new Date()): string {
  const h = istanbulHour(now);
  if (h >= 5 && h < 11) return "Günaydın";
  if (h >= 11 && h < 18) return "Merhaba";
  return "İyi akşamlar";
}

// Ayın ilk günü (YYYY-MM-01), delta ay kaydırılmış.
export function monthStart(today: string, delta = 0): string {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1 + delta;
  const d = new Date(Date.UTC(y, m, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

export interface DashAppointment { id: string; customerName: string; serviceName: string; staffName: string | null; startsAt: string; status: string; phone: string }
export interface DashMoney {
  todayIncome: number;
  monthIncome: number;
  monthExpense: number;
  prevMonthIncome: number;
  months: Array<{ key: string; income: number; expense: number }>;
  recent: Array<{ id: string; kind: "gelir" | "gider"; category: string; description: string; method: string; amount: number; occurredAt: string }>;
}
export interface DashItem { id: string; title: string; subtitle: string; date: string | null; badge?: string }
export interface Dashboard {
  name: string;
  greeting: string;
  today: string;
  todayCount: number;
  weekCount: number;
  todayList: DashAppointment[];
  upcoming: DashAppointment[];
  money: DashMoney | null;
  pendingReviews: number;
  sector: { title: string; href: string; empty: string; items: DashItem[]; countLabel: string; count: number } | null;
  inquiries: { count: number; items: DashItem[] } | null;
}

function toAppt(r: Record<string, unknown>): DashAppointment {
  return {
    id: String(r.id),
    customerName: String(r.customer_name),
    serviceName: String(r.service_name),
    staffName: r.staff_name ? String(r.staff_name) : null,
    startsAt: new Date(r.starts_at as string).toISOString(),
    status: String(r.status),
    phone: String(r.customer_phone ?? ""),
  };
}

const iso = (d: unknown) => (d instanceof Date ? dayKey(d) : d ? String(d).slice(0, 10) : null);

export async function getDashboard(
  db: Db,
  tenantId: string,
  opts: { userId: string; tenantName: string; sector: string | null; isOwner: boolean; scope: Scope; modules: Modules },
  now = new Date(),
): Promise<Dashboard> {
  const today = dayKey(now);
  const dayStart = new Date(`${today}T00:00:00${TZ}`).getTime();
  const [sAll, sStaff] = scopeArgs(opts.scope);
  const on = (mod: string) => moduleAppliesTo(mod, opts.sector) && (opts.modules as Record<string, boolean>)[mod] !== false;

  return withTenant(db, tenantId, async (tx) => {
    const me = await tx.query<{ name: string }>("SELECT name FROM staff WHERE user_id = $1 LIMIT 1", [opts.userId]);
    const name = me.rows[0]?.name ?? opts.tenantName;

    const apptSql = `SELECT a.id, a.customer_name, a.customer_phone, a.service_name, a.starts_at, a.status, s.name AS staff_name
      FROM appointments a LEFT JOIN staff s ON s.id = a.staff_id
      WHERE a.starts_at >= $1 AND a.starts_at < $2 AND a.status <> 'iptal' AND ($3::boolean OR a.staff_id = $4)
      ORDER BY a.starts_at LIMIT $5`;
    const todayRows = await tx.query<Record<string, unknown>>(apptSql, [new Date(dayStart).toISOString(), new Date(dayStart + DAY_MS).toISOString(), sAll, sStaff, 50]);
    const upRows = await tx.query<Record<string, unknown>>(apptSql, [new Date(dayStart + DAY_MS).toISOString(), new Date(dayStart + 8 * DAY_MS).toISOString(), sAll, sStaff, 6]);
    const week = await tx.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM appointments WHERE starts_at >= $1 AND starts_at < $2 AND status <> 'iptal' AND ($3::boolean OR staff_id = $4)`,
      [new Date(dayStart).toISOString(), new Date(dayStart + 7 * DAY_MS).toISOString(), sAll, sStaff],
    );

    let money: DashMoney | null = null;
    if (opts.isOwner && opts.modules.ledger !== false) {
      const from = new Date(`${monthStart(today, -5)}T00:00:00${TZ}`).toISOString();
      const monthly = await tx.query<{ m: string; kind: string; total: string }>(
        `SELECT to_char(occurred_at AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM') AS m, kind, sum(amount_tl)::text AS total
         FROM ledger_entries WHERE occurred_at >= $1 GROUP BY 1, 2`,
        [from],
      );
      const todayInc = await tx.query<{ t: string }>(
        `SELECT COALESCE(sum(amount_tl), 0)::text AS t FROM ledger_entries WHERE kind = 'gelir' AND occurred_at >= $1`,
        [new Date(dayStart).toISOString()],
      );
      const recent = await tx.query<Record<string, unknown>>(
        "SELECT id, kind, category, description, method, amount_tl, occurred_at FROM ledger_entries ORDER BY occurred_at DESC LIMIT 5",
      );
      const months = Array.from({ length: 6 }, (_, i) => ({ key: monthStart(today, i - 5).slice(0, 7), income: 0, expense: 0 }));
      for (const r of monthly.rows) {
        const m = months.find((x) => x.key === r.m);
        if (m) m[r.kind === "gelir" ? "income" : "expense"] += Number(r.total);
      }
      money = {
        todayIncome: Number(todayInc.rows[0].t),
        monthIncome: months[5].income,
        monthExpense: months[5].expense,
        prevMonthIncome: months[4].income,
        months,
        recent: recent.rows.map((r) => ({ id: String(r.id), kind: r.kind as "gelir" | "gider", category: String(r.category), description: String(r.description ?? ""), method: String(r.method ?? ""), amount: Number(r.amount_tl), occurredAt: new Date(r.occurred_at as string).toISOString() })),
      };
    }

    const pending = opts.isOwner
      ? Number((await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM reviews WHERE status = 'pending'")).rows[0].n)
      : 0;

    let inquiries: Dashboard["inquiries"] = null;
    if (opts.isOwner && on("venue_inquiries")) {
      const q = await tx.query<Record<string, unknown>>(
        "SELECT id, name, event_date, guest_count, created_at FROM venue_inquiries WHERE status = 'yeni' ORDER BY created_at DESC",
      );
      inquiries = {
        count: q.rows.length,
        items: q.rows.slice(0, 4).map((r) => ({
          id: String(r.id),
          title: String(r.name),
          subtitle: r.guest_count ? `${r.guest_count} kişi` : "Kişi sayısı belirtilmedi",
          date: iso(r.event_date),
        })),
      };
    }

    let sector: Dashboard["sector"] = null;
    if (opts.sector === "dugun-salonu" && on("venue_calendar")) {
      const r = await tx.query<Record<string, unknown>>(
        `SELECT s.id, s.couple_name, s.session_date, s.slot, s.guest_count, h.name AS hall FROM venue_sessions s
         LEFT JOIN venue_halls h ON h.id = s.hall_id
         WHERE s.status = 'aktif' AND s.stage <> 'teklif' AND s.session_date >= $1 ORDER BY s.session_date, s.slot LIMIT 5`,
        [today],
      );
      const c = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM venue_sessions WHERE status = 'aktif' AND stage <> 'teklif' AND session_date >= $1 AND session_date < ($1::date + 30)", [today]);
      sector = {
        title: "Yaklaşan düğünler", href: "takvim", empty: "Önümüzdeki günlerde seans yok.", countLabel: "30 gün içinde seans", count: c.rows[0].n,
        items: r.rows.map((x) => ({ id: String(x.id), title: String(x.couple_name), subtitle: [x.hall, x.slot === "gece" ? "Gece" : "Gündüz", x.guest_count ? `${x.guest_count} kişi` : null].filter(Boolean).join(" · "), date: iso(x.session_date) })),
      };
    } else if (opts.sector === "organizasyon" && on("org_events")) {
      const r = await tx.query<Record<string, unknown>>(
        "SELECT id, title, client_name, event_date, location, status FROM org_events WHERE status IN ('taslak', 'onaylandi') AND event_date >= $1 ORDER BY event_date LIMIT 5",
        [today],
      );
      const c = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM org_events WHERE status IN ('taslak', 'onaylandi') AND event_date >= $1", [today]);
      sector = {
        title: "Yaklaşan etkinlikler", href: "etkinlikler", empty: "Planlanmış etkinlik yok.", countLabel: "aktif etkinlik", count: c.rows[0].n,
        items: r.rows.map((x) => ({ id: String(x.id), title: String(x.title), subtitle: [x.client_name, x.location].filter(Boolean).join(" · "), date: iso(x.event_date), badge: x.status === "taslak" ? "Taslak" : "Onaylandı" })),
      };
    } else if (opts.sector === "sac-makyaj" && on("bridal_files")) {
      const r = await tx.query<Record<string, unknown>>(
        `SELECT id, bride_name, package,
           CASE WHEN trial_date >= $1 AND (wedding_date IS NULL OR wedding_date < $1 OR trial_date <= wedding_date) THEN trial_date ELSE wedding_date END AS next_date,
           (trial_date >= $1 AND (wedding_date IS NULL OR wedding_date < $1 OR trial_date <= wedding_date)) AS is_trial
         FROM bridal_files WHERE status NOT IN ('tamamlandi', 'iptal') AND (trial_date >= $1 OR wedding_date >= $1)
         ORDER BY next_date LIMIT 5`,
        [today],
      );
      const c = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM bridal_files WHERE status NOT IN ('tamamlandi', 'iptal')");
      sector = {
        title: "Yaklaşan gelinler", href: "gelin", empty: "Yaklaşan prova veya düğün yok.", countLabel: "aktif gelin dosyası", count: c.rows[0].n,
        items: r.rows.map((x) => ({ id: String(x.id), title: String(x.bride_name), subtitle: [x.is_trial ? "Prova" : "Düğün günü", x.package].filter(Boolean).join(" · "), date: iso(x.next_date) })),
      };
    } else if (opts.sector === "fotografci" && on("photo_delivery")) {
      const r = await tx.query<Record<string, unknown>>(
        "SELECT id, title, client_name, expires_at, submitted_at FROM delivery_sessions WHERE NOT closed ORDER BY submitted_at DESC NULLS LAST, created_at DESC LIMIT 5",
      );
      const c = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM delivery_sessions WHERE NOT closed AND submitted_at IS NOT NULL");
      sector = {
        title: "Fotoğraf seçimleri", href: "teslim", empty: "Açık teslim bağlantısı yok.", countLabel: "seçim tamamlandı", count: c.rows[0].n,
        items: r.rows.map((x) => ({ id: String(x.id), title: String(x.title), subtitle: String(x.client_name || "Müşteri"), date: x.submitted_at ? null : iso(x.expires_at), badge: x.submitted_at ? "Seçim geldi" : "Bekleniyor" })),
      };
    }

    return {
      name,
      greeting: greeting(now),
      today,
      todayCount: todayRows.rows.length,
      weekCount: week.rows[0].n,
      todayList: todayRows.rows.map(toAppt),
      upcoming: upRows.rows.map(toAppt),
      money,
      pendingReviews: pending,
      sector,
      inquiries,
    };
  });
}
