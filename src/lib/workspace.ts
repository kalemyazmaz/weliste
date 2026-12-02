import { randomUUID } from "node:crypto";
import { Db, withTenant } from "./db";
import { AppError } from "./errors";
import { audit, getTenant, normalizePhone } from "./service";
import { syncBookingListing } from "./booking-listing";
import { DEFAULT_CLOSE_MIN, DEFAULT_OPEN_MIN } from "./appointments";
import { isVenueMenu } from "./venue-catalog";

// İşletme ayarları: hizmetler, personel ve profil. Tüm sorgular kiracı bağlamında çalışır (RLS).

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// ---------- Hizmetler ----------
export type ServiceKind = "paket" | "hizmet";
export type DurationType = "tam" | "yarim" | "saatlik";
export interface Deliverable { name: string; qty: string }
export interface ServiceRow {
  id: string; name: string; priceTl: number; durationMin: number; guestCount: number | null; menu: string | null; features: string[]; costTl: number; tag: string; active: boolean;
  kind: ServiceKind; durationType: DurationType; depositTl: number; vatRate: number; vatIncluded: boolean; deliverables: Deliverable[];
}
export const VAT_RATES = [0, 1, 10, 20] as const;

// Paket / teklif alanları: tür, süre tipi, kapora, KDV ve teslim edilecek ürünler. undefined = gönderilmedi (değişmez).
function offerFields(b: Record<string, unknown>, price: number, bad: string[]) {
  const kind = b.kind === undefined ? undefined : b.kind === "hizmet" ? "hizmet" : b.kind === "paket" ? "paket" : (bad.push("kind"), undefined);
  const durationType = b.durationType === undefined ? undefined : ["tam", "yarim", "saatlik"].includes(String(b.durationType)) ? (String(b.durationType) as DurationType) : (bad.push("durationType"), undefined);
  let depositTl: number | undefined;
  if (b.depositTl !== undefined) {
    depositTl = b.depositTl === "" || b.depositTl === null ? 0 : Number(String(b.depositTl).replace(",", "."));
    if (!Number.isFinite(depositTl) || depositTl < 0 || (price > 0 && depositTl > price)) bad.push("depositTl");
  }
  let vatRate: number | undefined;
  if (b.vatRate !== undefined) { vatRate = Number(b.vatRate); if (!(VAT_RATES as readonly number[]).includes(vatRate)) bad.push("vatRate"); }
  const vatIncluded = b.vatIncluded === undefined ? undefined : b.vatIncluded === true || b.vatIncluded === "true";
  let deliverables: Deliverable[] | undefined;
  if (b.deliverables !== undefined) {
    const list = Array.isArray(b.deliverables) ? b.deliverables : [];
    deliverables = list.map((x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      return { name: typeof o.name === "string" ? o.name.trim() : "", qty: typeof o.qty === "string" ? o.qty.trim() : "" };
    }).filter((x) => x.name);
    if (deliverables.length > 20 || deliverables.some((x) => x.name.length > 80 || x.qty.length > 30)) bad.push("deliverables");
  }
  return { kind, durationType, depositTl, vatRate, vatIncluded, deliverables };
}

// Düğün salonu hizmetinde kişi sayısı ve menü zorunludur; diğer sektörlerde bu alanlar kullanılmaz.
function venueFields(sector: string | null | undefined, b: Record<string, unknown>, bad: string[]): { guestCount: number | null; menu: string | null } {
  if (sector !== "dugun-salonu") return { guestCount: null, menu: null };
  const guests = Number(b.guestCount);
  if (!Number.isInteger(guests) || guests < 1 || guests > 5000) bad.push("guestCount");
  if (!isVenueMenu(b.menu)) bad.push("menu");
  return { guestCount: Number.isInteger(guests) ? guests : null, menu: isVenueMenu(b.menu) ? b.menu : null };
}

export async function listServices(db: Db, tenantId: string): Promise<ServiceRow[]> {
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query("SELECT id, name, price_tl::text AS price_tl, duration_min, guest_count, menu, features, cost_tl::text AS cost_tl, tag, active, kind, duration_type, deposit_tl::text AS deposit_tl, vat_rate, vat_included, deliverables FROM services ORDER BY created_at");
    return r.rows.map((x) => ({
      id: String(x.id), name: String(x.name), priceTl: Number(x.price_tl), durationMin: Number(x.duration_min), guestCount: x.guest_count === null ? null : Number(x.guest_count), menu: x.menu ? String(x.menu) : null,
      features: String(x.features ?? "").split("\n").map((l) => l.trim()).filter(Boolean), costTl: Number(x.cost_tl ?? 0), tag: String(x.tag ?? ""), active: x.active !== false,
      kind: x.kind === "hizmet" ? "hizmet" : "paket", durationType: (["tam", "yarim", "saatlik"].includes(String(x.duration_type)) ? x.duration_type : "saatlik") as DurationType,
      depositTl: Number(x.deposit_tl ?? 0), vatRate: Number(x.vat_rate ?? 20), vatIncluded: x.vat_included !== false,
      deliverables: Array.isArray(x.deliverables) ? (x.deliverables as Deliverable[]).map((d) => ({ name: String(d.name ?? ""), qty: String(d.qty ?? "") })) : [],
    }));
  });
}

// Paket ayrıntıları: kapsam maddeleri (satır başına bir madde, en fazla 12), tahmini maliyet, kısa etiket, satış durumu.
function packageFields(b: Record<string, unknown>, bad: string[]): { features: string; costTl: number; tag: string; active: boolean } {
  const lines = (Array.isArray(b.features) ? b.features.map(String) : typeof b.features === "string" ? b.features.split("\n") : [])
    .map((l) => l.trim().slice(0, 120)).filter(Boolean);
  if (lines.length > 12) bad.push("features");
  const cost = b.costTl === undefined || b.costTl === "" || b.costTl === null ? 0 : Number(b.costTl);
  if (!Number.isFinite(cost) || cost < 0 || cost > 1e9) bad.push("costTl");
  const tag = typeof b.tag === "string" ? b.tag.trim() : "";
  if (tag.length > 30) bad.push("tag");
  return { features: lines.slice(0, 12).join("\n"), costTl: cost, tag, active: b.active !== false && b.active !== "false" };
}

export async function addService(db: Db, tenantId: string, raw: unknown, actor?: string): Promise<void> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const name = clean(b.name, 120);
  const price = Number(b.priceTl ?? 0);
  const duration = Number(b.durationMin ?? 60);
  const bad: string[] = [];
  if (name.length < 2) bad.push("name");
  if (!Number.isFinite(price) || price < 0) bad.push("priceTl");
  if (!Number.isInteger(duration) || duration < 1 || duration > 720) bad.push("durationMin");
  const tenant = await getTenant(db, tenantId);
  const venue = venueFields(tenant?.sector, b, bad);
  const pkg = packageFields(b, bad);
  const offer = offerFields(b, price, bad);
  if (bad.length) throw new AppError(422, "validation", bad);
  await withTenant(db, tenantId, async (tx) => {
    const id = randomUUID();
    await tx.query("INSERT INTO services (id, tenant_id, name, price_tl, duration_min, guest_count, menu, features, cost_tl, tag, active) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)", [id, tenantId, name, price, duration, venue.guestCount, venue.menu, pkg.features, pkg.costTl, pkg.tag, pkg.active]);
    await writeOffer(tx, id, offer);
    await audit(tx, tenantId, actor, "service.add", id, { name });
  });
}

export async function updateService(db: Db, tenantId: string, id: string, raw: unknown, actor?: string): Promise<void> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const name = clean(b.name, 120);
  const price = Number(b.priceTl ?? 0);
  const duration = Number(b.durationMin ?? 60);
  const bad: string[] = [];
  if (name.length < 2) bad.push("name");
  if (!Number.isFinite(price) || price < 0) bad.push("priceTl");
  if (!Number.isInteger(duration) || duration < 1 || duration > 720) bad.push("durationMin");
  const tenant = await getTenant(db, tenantId);
  const venue = venueFields(tenant?.sector, b, bad);
  const pkg = packageFields(b, bad);
  const offer = offerFields(b, price, bad);
  if (bad.length) throw new AppError(422, "validation", bad);
  await withTenant(db, tenantId, async (tx) => {
    // Gönderilmeyen paket alanları korunur (eski istemciler yalnızca ad/süre/fiyat gönderir).
    const r = await tx.query(
      `UPDATE services SET name = $2, price_tl = $3, duration_min = $4, guest_count = $5, menu = $6,
         features = CASE WHEN $7 THEN $8 ELSE features END, cost_tl = CASE WHEN $9 THEN $10 ELSE cost_tl END,
         tag = CASE WHEN $11 THEN $12 ELSE tag END, active = CASE WHEN $13 THEN $14 ELSE active END
       WHERE id = $1 RETURNING id`,
      [id, name, price, duration, venue.guestCount, venue.menu, b.features !== undefined, pkg.features, b.costTl !== undefined, pkg.costTl, b.tag !== undefined, pkg.tag, b.active !== undefined, pkg.active],
    );
    if (!r.rows.length) throw new AppError(404, "not_found");
    await writeOffer(tx, id, offer);
    await audit(tx, tenantId, actor, "service.update", id, { name });
  });
}

async function writeOffer(tx: { query: (q: string, p?: unknown[]) => Promise<unknown> }, id: string, o: ReturnType<typeof offerFields>): Promise<void> {
  await tx.query(
    `UPDATE services SET kind = COALESCE($2, kind), duration_type = COALESCE($3, duration_type), deposit_tl = COALESCE($4, deposit_tl),
       vat_rate = COALESCE($5, vat_rate), vat_included = COALESCE($6, vat_included), deliverables = COALESCE($7::jsonb, deliverables) WHERE id = $1`,
    [id, o.kind ?? null, o.durationType ?? null, o.depositTl ?? null, o.vatRate ?? null, o.vatIncluded ?? null, o.deliverables ? JSON.stringify(o.deliverables) : null],
  );
}

export async function deleteService(db: Db, tenantId: string, id: string, actor?: string): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    const r = await tx.query("DELETE FROM services WHERE id = $1 RETURNING name", [id]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    await audit(tx, tenantId, actor, "service.delete", id, { name: r.rows[0].name });
  });
}

// ---------- Personel ----------
export interface StaffRow { id: string; name: string; role: string; userId: string | null; active: boolean; color: string; viewAll: boolean; finance: boolean; hidePhones: boolean; photo: string | null; online: boolean; phone: string; email: string }

// Çevrimiçi: panel hesabı bağlı ve son 5 dakikada paneli kullanmış.
export const ONLINE_SQL = "(SELECT u.last_seen_at > now() - interval '5 minutes' FROM users u WHERE u.id = s.user_id)";
const STAFF_PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export { STAFF_COLORS } from "./staff-colors";
const HEX = /^#[0-9A-Fa-f]{6}$/;

// Renk ve yetki anahtarları: yalnızca gönderilen alanlar döner (undefined = değişmez).
function staffExtras(b: Record<string, unknown>, bad: string[]) {
  let color: string | undefined;
  if ("color" in b) { color = typeof b.color === "string" ? b.color.trim() : ""; if (color && !HEX.test(color)) bad.push("color"); }
  const flag = (k: string) => (k in b ? b[k] === true || b[k] === "true" : undefined);
  // Fotoğraf: undefined = değişmez, null/"" = kaldır.
  let photo: string | null | undefined;
  if ("photo" in b) {
    photo = typeof b.photo === "string" && b.photo ? b.photo : null;
    if (photo && (!STAFF_PHOTO_RE.test(photo) || photo.length > 200000)) bad.push("photo");
  }
  // İletişim: telefon (90 ile başlayan rakamlar) ve e-posta; boş bırakılabilir.
  let phone: string | undefined;
  if ("phone" in b) {
    const raw = typeof b.phone === "string" ? b.phone.trim() : "";
    phone = raw ? (normalizePhone(raw) ?? (bad.push("phone"), "")) : "";
  }
  let email: string | undefined;
  if ("email" in b) {
    email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
    if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)) bad.push("email");
  }
  return { color, viewAll: flag("viewAll"), finance: flag("finance"), hidePhones: flag("hidePhones"), photo, phone, email };
}

export async function listStaff(db: Db, tenantId: string): Promise<StaffRow[]> {
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query(`SELECT s.id, s.name, s.role, s.user_id, s.active, s.color, s.view_all, s.finance, s.hide_phones, s.photo, s.phone, s.email, COALESCE(${ONLINE_SQL}, false) AS online FROM staff s ORDER BY s.created_at`);
    return r.rows.map((x) => ({
      id: String(x.id), name: String(x.name), role: String(x.role), userId: x.user_id ? String(x.user_id) : null, active: Boolean(x.active),
      color: String(x.color ?? ""), viewAll: Boolean(x.view_all), finance: Boolean(x.finance), hidePhones: Boolean(x.hide_phones),
      photo: x.photo ? String(x.photo) : null, online: Boolean(x.online), phone: String(x.phone ?? ""), email: String(x.email ?? ""),
    }));
  });
}

export async function addStaff(db: Db, tenantId: string, raw: unknown, actor?: string): Promise<void> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const name = clean(b.name, 120);
  const role = clean(b.role, 80);
  const bad: string[] = [];
  if (name.length < 2) bad.push("name");
  const x = staffExtras(b, bad);
  if (bad.length) throw new AppError(422, "validation", bad);
  await withTenant(db, tenantId, async (tx) => {
    const id = randomUUID();
    await tx.query("INSERT INTO staff (id, tenant_id, name, role, color, view_all, finance, hide_phones, photo, phone, email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
      [id, tenantId, name, role, x.color ?? "", x.viewAll ?? false, x.finance ?? false, x.hidePhones ?? false, x.photo ?? null, x.phone ?? "", x.email ?? ""]);
    await audit(tx, tenantId, actor, "staff.add", id, { name });
  });
}

export async function updateStaff(db: Db, tenantId: string, id: string, raw: unknown, actor?: string): Promise<void> {
  const b = (raw ?? {}) as Record<string, unknown>;
  // Yalnızca gönderilen alanlar değişir (ad, unvan, aktiflik, hesap bağlantısı).
  const name = "name" in b ? clean(b.name, 120) : null;
  if (name !== null && name.length < 2) throw new AppError(422, "validation", ["name"]);
  const role = "role" in b ? clean(b.role, 80) : null;
  const active = "active" in b ? (b.active === true || b.active === "true") : null;
  const bad: string[] = [];
  const x = staffExtras(b, bad);
  if (bad.length) throw new AppError(422, "validation", bad);
  await withTenant(db, tenantId, async (tx) => {
    const before = await tx.query<{ view_all: boolean; finance: boolean; hide_phones: boolean }>("SELECT view_all, finance, hide_phones FROM staff WHERE id = $1", [id]);
    const r = await tx.query(
      `UPDATE staff SET name = COALESCE($2, name), role = COALESCE($3, role), active = COALESCE($4, active),
         color = COALESCE($5, color), view_all = COALESCE($6, view_all), finance = COALESCE($7, finance), hide_phones = COALESCE($8, hide_phones),
         photo = CASE WHEN $9 THEN $10 ELSE photo END, phone = COALESCE($11, phone), email = COALESCE($12, email)
       WHERE id = $1 RETURNING id, name, view_all, finance, hide_phones`,
      [id, name, role, active, x.color ?? null, x.viewAll ?? null, x.finance ?? null, x.hidePhones ?? null, x.photo !== undefined, x.photo ?? null, x.phone ?? null, x.email ?? null],
    );
    if (!r.rows.length) throw new AppError(404, "not_found");
    // Hesap bağlantısı yalnızca "userId" gönderildiğinde değişir. Bağlı kullanıcı işletmenin üyesi olmalıdır.
    if ("userId" in b) {
      const userId = typeof b.userId === "string" && b.userId ? b.userId : null;
      if (userId) {
        const m = await tx.query("SELECT 1 FROM memberships WHERE tenant_id = $1 AND user_id = $2", [tenantId, userId]);
        if (!m.rows.length) throw new AppError(422, "validation", ["userId"]);
        const taken = await tx.query("SELECT 1 FROM staff WHERE user_id = $1 AND id <> $2", [userId, id]);
        if (taken.rows.length) throw new AppError(409, "user_already_linked");
      }
      await tx.query("UPDATE staff SET user_id = $2 WHERE id = $1", [id, userId]);
    }
    // Yetki değişiklikleri denetim kaydına önce/sonra olarak yazılır.
    const b0 = before.rows[0], a0 = r.rows[0];
    const perms = b0 && (b0.view_all !== a0.view_all || b0.finance !== a0.finance || b0.hide_phones !== a0.hide_phones)
      ? { perms: { viewAll: a0.view_all, finance: a0.finance, hidePhones: a0.hide_phones }, permsBefore: { viewAll: b0.view_all, finance: b0.finance, hidePhones: b0.hide_phones } } : {};
    await audit(tx, tenantId, actor, "staff.update", id, { name: String(a0.name), ...perms });
  });
}

export async function deleteStaff(db: Db, tenantId: string, id: string, actor?: string): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    // Gelecekteki onaylı randevusu olan personel silinemez; aksi halde randevular sahipsiz kalır.
    const upcoming = await tx.query(
      "SELECT 1 FROM appointments WHERE staff_id = $1 AND status = 'onaylandi' AND ends_at > now() LIMIT 1",
      [id],
    );
    if (upcoming.rows.length) throw new AppError(409, "staff_has_appointments");
    const r = await tx.query("DELETE FROM staff WHERE id = $1 RETURNING name", [id]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    await audit(tx, tenantId, actor, "staff.delete", id, { name: r.rows[0].name });
  });
}

// ---------- Profil ve yayın ----------
export type DayHours = { open: number; close: number } | null; // null = kapalı gün
export interface ProfileRow { description: string; phone: string; email: string; address: string; published: boolean; opensMin: number; closesMin: number; dayHours: DayHours[] }

const defaultDays = (): DayHours[] => Array.from({ length: 7 }, () => ({ open: DEFAULT_OPEN_MIN, close: DEFAULT_CLOSE_MIN }));
const EMPTY_PROFILE: ProfileRow = { description: "", phone: "", email: "", address: "", published: false, opensMin: DEFAULT_OPEN_MIN, closesMin: DEFAULT_CLOSE_MIN, dayHours: defaultDays() };

// "HH:MM" -> dakika. Yalnızca 30 dakikalık adımlar kabul edilir.
function clock(v: unknown, fallback: number): number | null {
  if (v === undefined || v === null || v === "") return fallback;
  const m = /^(\d{2}):(\d{2})$/.exec(String(v));
  if (!m) return null;
  const min = Number(m[1]) * 60 + Number(m[2]);
  if (Number(m[1]) > 23 || Number(m[2]) > 59 || min % 30 !== 0) return null;
  return min;
}

const minToClock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
export { minToClock };

export async function getProfile(db: Db, tenantId: string): Promise<ProfileRow> {
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query("SELECT description, phone, email, address, published, opens_min, closes_min, day_hours FROM tenant_profiles");
    const x = r.rows[0];
    if (!x) return EMPTY_PROFILE;
    const stored = x.day_hours as Array<{ open: number; close: number } | null> | null;
    const dayHours: DayHours[] = Array.isArray(stored) && stored.length === 7
      ? stored.map((d) => (d ? { open: Number(d.open), close: Number(d.close) } : null))
      : Array.from({ length: 7 }, () => ({ open: Number(x.opens_min), close: Number(x.closes_min) }));
    return {
      description: String(x.description), phone: String(x.phone), email: String(x.email),
      address: String(x.address), published: Boolean(x.published),
      opensMin: Number(x.opens_min), closesMin: Number(x.closes_min), dayHours,
    };
  });
}

// Gün listesi: 7 eleman (0 = Pazar). Her eleman {opensAt, closesAt} ya da kapalı gün için {on: false}.
// Liste gönderilmediyse null döner ve mevcut gün ayarları korunur.
function parseDays(raw: unknown): DayHours[] | null {
  if (!Array.isArray(raw)) return null;
  if (raw.length !== 7) throw new AppError(422, "validation", ["dayHours"]);
  const bad: string[] = [];
  const days = raw.map((d) => {
    const x = (d ?? {}) as Record<string, unknown>;
    if (x.on === false || x.on === "false") return null;
    const open = clock(x.opensAt, DEFAULT_OPEN_MIN);
    const close = clock(x.closesAt, DEFAULT_CLOSE_MIN);
    if (open === null || close === null || close <= open || close > 1440) { bad.push("dayHours"); return null; }
    return { open, close };
  });
  if (bad.length) throw new AppError(422, "validation", ["dayHours"]);
  return days;
}

export function parseProfile(raw: unknown): Omit<ProfileRow, "published"> & { published: boolean | null; dayHoursInput: DayHours[] | null } {
  const b = (raw ?? {}) as Record<string, unknown>;
  const email = clean(b.email, 254);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError(422, "validation", ["email"]);
  const opensMin = clock(b.opensAt, DEFAULT_OPEN_MIN);
  const closesMin = clock(b.closesAt, DEFAULT_CLOSE_MIN);
  const hours: string[] = [];
  if (opensMin === null) hours.push("opensAt");
  if (closesMin === null) hours.push("closesAt");
  if (opensMin !== null && closesMin !== null && (closesMin <= opensMin || closesMin > 1440)) hours.push("closesAt");
  if (hours.length) throw new AppError(422, "validation", hours);
  return {
    description: clean(b.description, 2000),
    phone: clean(b.phone, 30),
    email,
    address: clean(b.address, 300),
    // Gönderilmezse mevcut yayın durumu korunur (yayın İşletme profili sayfasından değiştirilir).
    published: b.published === undefined ? null : b.published === true || b.published === "true",
    opensMin: opensMin!,
    closesMin: closesMin!,
    dayHours: [],
    dayHoursInput: parseDays(b.dayHours),
  };
}

export async function saveProfile(db: Db, tenantId: string, raw: unknown, actor?: string): Promise<void> {
  const p = parseProfile(raw);
  const tenant = await getTenant(db, tenantId);
  if (!tenant) throw new AppError(404, "not_found");
  await withTenant(db, tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO tenant_profiles (tenant_id, description, phone, email, address, published, opens_min, closes_min, day_hours, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, now())
       ON CONFLICT (tenant_id) DO UPDATE SET description = EXCLUDED.description, phone = EXCLUDED.phone, email = EXCLUDED.email,
         address = EXCLUDED.address, published = COALESCE($10, tenant_profiles.published), opens_min = EXCLUDED.opens_min,
         closes_min = EXCLUDED.closes_min,
         day_hours = COALESCE(EXCLUDED.day_hours, tenant_profiles.day_hours), updated_at = now()`,
      [tenantId, p.description, p.phone, p.email, p.address, p.published ?? false, p.opensMin, p.closesMin, p.dayHoursInput ? JSON.stringify(p.dayHoursInput) : null, p.published],
    );
    await audit(tx, tenantId, actor, "profile.save", tenantId, { published: p.published });
  });
  if (tenant.sector) {
    const cur = await withTenant(db, tenantId, (tx) => tx.query<{ published: boolean }>("SELECT published FROM tenant_profiles"));
    await syncBookingListing(db, tenantId, tenant.sector, tenant.name, tenant.city, p.description, Boolean(cur.rows[0]?.published));
  }
}

// Yalnızca yayın durumunu değiştirir; diğer profil alanlarına dokunmaz.
export async function setPublished(db: Db, tenantId: string, raw: unknown, actor?: string): Promise<boolean> {
  const v = (raw as Record<string, unknown> | null)?.published;
  if (typeof v !== "boolean") throw new AppError(422, "validation", ["published"]);
  const tenant = await getTenant(db, tenantId);
  if (!tenant) throw new AppError(404, "not_found");
  const description = await withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<{ description: string }>(
      `INSERT INTO tenant_profiles (tenant_id, published, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (tenant_id) DO UPDATE SET published = EXCLUDED.published, updated_at = now() RETURNING description`,
      [tenantId, v],
    );
    await audit(tx, tenantId, actor, v ? "profile.publish" : "profile.unpublish", tenantId, {});
    return r.rows[0]?.description ?? "";
  });
  if (tenant.sector) await syncBookingListing(db, tenantId, tenant.sector, tenant.name, tenant.city, description, v);
  return v;
}
