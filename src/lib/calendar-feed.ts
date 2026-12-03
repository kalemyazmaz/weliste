import { randomBytes } from "node:crypto";
import { Db, withTenant } from "./db";
import { audit } from "./service";

// Takvim aboneliği (iCal / RFC 5545). Kullanıcıya özel gizli bağlantı; Apple, Google ve Outlook takvimleri
// bu adresi düzenli aralıklarla çeker. Sahip tüm randevuları, üye yalnızca kendi personel kaydının randevularını görür.
// Ekipten çıkarılan kullanıcının bağlantısı çalışmaz.

export interface FeedInfo { token: string; createdAt: string; lastFetchedAt: string | null }

const newToken = () => randomBytes(24).toString("base64url"); // 32 karakter, 192 bit
const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;

export async function getFeed(db: Db, tenantId: string, userId: string): Promise<FeedInfo | null> {
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<Record<string, unknown>>("SELECT token, created_at, last_fetched_at FROM calendar_feeds WHERE user_id = $1", [userId]);
    const x = r.rows[0];
    return x ? { token: String(x.token), createdAt: new Date(x.created_at as string).toISOString(), lastFetchedAt: x.last_fetched_at ? new Date(x.last_fetched_at as string).toISOString() : null } : null;
  });
}

// Bağlantı oluşturur ya da yeniler (eski bağlantı hemen geçersiz olur).
export async function rotateFeed(db: Db, tenantId: string, userId: string, actor?: string): Promise<FeedInfo> {
  const token = newToken();
  await withTenant(db, tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO calendar_feeds (tenant_id, user_id, token) VALUES ($1, $2, $3)
       ON CONFLICT (tenant_id, user_id) DO UPDATE SET token = EXCLUDED.token, created_at = now(), last_fetched_at = NULL`,
      [tenantId, userId, token],
    );
    await audit(tx, tenantId, actor, "calendar_feed.rotate", userId, {});
  });
  return (await getFeed(db, tenantId, userId))!;
}

export async function deleteFeed(db: Db, tenantId: string, userId: string, actor?: string): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    await tx.query("DELETE FROM calendar_feeds WHERE user_id = $1", [userId]);
    await audit(tx, tenantId, actor, "calendar_feed.delete", userId, {});
  });
}

// ---------- iCal üretimi ----------
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const utc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const dateOnly = (d: string) => d.replace(/-/g, "");
const nextDay = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 86400000).toISOString().slice(0, 10).replace(/-/g, "");

// Satırlar 75 bayttan uzunsa katlanır (RFC 5545 §3.1); çok baytlı karakterler bölünmez.
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let cur = "";
  let size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > (parts.length ? 74 : 75)) { parts.push(cur); cur = ""; size = 0; }
    cur += ch; size += n;
  }
  parts.push(cur);
  return parts.join("\r\n ");
}

interface Ev { uid: string; summary: string; description: string; start: Date | string; end: Date | string; status?: "CONFIRMED" | "TENTATIVE" | "CANCELLED"; location?: string }

export function buildIcs(calName: string, events: Ev[], now = new Date()): string {
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Weliste//Randevu Takvimi//TR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(calName)}`, "X-WR-TIMEZONE:Europe/Istanbul", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
  ];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.uid}@weliste`, `DTSTAMP:${utc(now)}`);
    if (typeof e.start === "string") lines.push(`DTSTART;VALUE=DATE:${dateOnly(e.start)}`, `DTEND;VALUE=DATE:${nextDay(e.end as string)}`);
    else lines.push(`DTSTART:${utc(e.start)}`, `DTEND:${utc(e.end as Date)}`);
    lines.push(`SUMMARY:${esc(e.summary)}`);
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
    lines.push(`STATUS:${e.status ?? "CONFIRMED"}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);

// Gizli bağlantıdan takvim üretir. Geçersiz bağlantı veya ekipten çıkarılmış kullanıcı: null.
// Aralık: 60 gün öncesi – 1 yıl sonrası. İptal edilen randevular takvimden düşsün diye CANCELLED olarak yazılır.
export async function feedIcs(db: Db, tenantId: string, token: string, now = new Date()): Promise<string | null> {
  if (!TOKEN_RE.test(token)) return null;
  return withTenant(db, tenantId, async (tx) => {
    const f = await tx.query<{ user_id: string; role: string | null; staff_id: string | null; name: string; sector: string | null }>(
      `SELECT f.user_id, m.role, (SELECT id FROM staff WHERE user_id = f.user_id LIMIT 1) AS staff_id, t.name, t.sector
       FROM calendar_feeds f JOIN tenants t ON t.id = f.tenant_id LEFT JOIN memberships m ON m.tenant_id = f.tenant_id AND m.user_id = f.user_id
       WHERE f.token = $1`,
      [token],
    );
    const row = f.rows[0];
    if (!row || !row.role) return null;
    const all = row.role === "owner";
    await tx.query("UPDATE calendar_feeds SET last_fetched_at = now() WHERE token = $1", [token]);
    const from = new Date(now.getTime() - 60 * 86400000).toISOString();
    const to = new Date(now.getTime() + 366 * 86400000).toISOString();
    const events: Ev[] = [];
    const a = await tx.query<Record<string, unknown>>(
      `SELECT a.id, a.customer_name, a.customer_phone, a.service_name, a.starts_at, a.ends_at, a.status, a.note, s.name AS staff,
              (COALESCE(a.service_price_tl, sv.price_tl, 0) + COALESCE((SELECT sum(qty * unit_price_tl) FROM appointment_items i WHERE i.appointment_id = a.id), 0))::text AS total,
              COALESCE((SELECT sum(amount_tl) FROM appointment_payments p WHERE p.appointment_id = a.id), 0)::text AS paid
       FROM appointments a LEFT JOIN staff s ON s.id = a.staff_id LEFT JOIN services sv ON sv.id = a.service_id
       WHERE a.starts_at >= $1 AND a.starts_at < $2 AND ($3::boolean OR a.staff_id = $4) ORDER BY a.starts_at LIMIT 5000`,
      [from, to, all, row.staff_id],
    );
    for (const x of a.rows) {
      const total = Number(x.total), paid = Number(x.paid);
      const desc = [
        `Müşteri: ${x.customer_name} (+${x.customer_phone})`,
        `Hizmet: ${x.service_name}`,
        x.staff ? `Personel: ${x.staff}` : "",
        total > 0 ? `Tutar: ${TL(total)}${paid > 0 ? ` · Ödenen: ${TL(paid)} · Kalan: ${TL(Math.max(0, total - paid))}` : ""}` : "",
        x.status === "tamamlandi" ? "Durum: Tamamlandı" : x.status === "gelmedi" ? "Durum: Gelmedi" : "",
        x.note ? `Not: ${x.note}` : "",
      ].filter(Boolean).join("\n");
      events.push({
        uid: `randevu-${x.id}`, summary: `${x.customer_name} · ${x.service_name}`, description: desc,
        start: new Date(x.starts_at as string), end: new Date(x.ends_at as string), status: x.status === "iptal" ? "CANCELLED" : "CONFIRMED",
      });
    }
    // Sektör kayıtları yalnızca sahibin takviminde (personel ataması bu kayıtlarda kapsam değildir).
    if (all && row.sector === "dugun-salonu") {
      const v = await tx.query<Record<string, unknown>>(
        `SELECT s.id, s.couple_name, s.session_date::text AS d, s.slot, s.guest_count, s.status, h.name AS hall FROM venue_sessions s
         LEFT JOIN venue_halls h ON h.id = s.hall_id WHERE s.stage <> 'teklif' AND s.session_date >= $1::date AND s.session_date < $2::date LIMIT 3000`,
        [from.slice(0, 10), to.slice(0, 10)],
      );
      for (const x of v.rows) {
        events.push({
          uid: `seans-${x.id}`, summary: `${x.slot === "gece" ? "Gece" : "Gündüz"} seansı · ${x.couple_name}`,
          description: [x.hall ? `Salon: ${x.hall}` : "", x.guest_count ? `${x.guest_count} kişi` : ""].filter(Boolean).join("\n"),
          start: String(x.d), end: String(x.d), status: x.status === "iptal" ? "CANCELLED" : "CONFIRMED",
        });
      }
    }
    if (all && row.sector === "organizasyon") {
      const o = await tx.query<Record<string, unknown>>(
        "SELECT id, title, client_name, event_date::text AS d, location, status FROM org_events WHERE event_date >= $1::date AND event_date < $2::date LIMIT 3000",
        [from.slice(0, 10), to.slice(0, 10)],
      );
      for (const x of o.rows) {
        events.push({
          uid: `etkinlik-${x.id}`, summary: `${x.title}${x.client_name ? ` · ${x.client_name}` : ""}`, description: x.status === "taslak" ? "Durum: Taslak" : "",
          start: String(x.d), end: String(x.d), location: x.location ? String(x.location) : undefined,
          status: x.status === "iptal" ? "CANCELLED" : x.status === "taslak" ? "TENTATIVE" : "CONFIRMED",
        });
      }
    }
    return buildIcs(`${row.name} · Weliste`, events, now);
  });
}
