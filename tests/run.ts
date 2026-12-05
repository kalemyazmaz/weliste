// Integration tests on a real PostgreSQL engine (PGlite, WASM).
// The app role is NOT a superuser and is not the table owner, so RLS is enforced
// exactly as it would be in production. Run with: npm test
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { confirmPasswordReset, createUser, currentUser, login, logout, membershipRole, requestPasswordReset, signup } from "../src/lib/auth";
import { assertSameOrigin, clientIp } from "../src/lib/security";
import { Db, Queryable, withTenant } from "../src/lib/db";
import { AppError } from "../src/lib/errors";
import { cancelAppointment, createAppointment, getSlots, listAppointments } from "../src/lib/appointments";
import { SECTOR_KEYS, SECTORS } from "../src/lib/sectors";
import { getBookingPage, listSectorListings } from "../src/lib/booking-public";
import { addService, addStaff, listServices, listStaff, saveProfile } from "../src/lib/workspace";
import { applySchema } from "../src/db/migrate";
import { audit, getTenant, listAudit } from "../src/lib/service";

async function createTestDb(): Promise<{ db: Db; pg: PGlite }> {
  const pg = new PGlite();
  const db: Db = {
    exec: async (sql) => {
      await pg.exec(sql);
    },
    transaction: (fn) =>
      pg.transaction(async (tx) => {
        // Every application transaction runs as the restricted app role.
        await tx.exec("SET LOCAL ROLE app_user");
        const q: Queryable = {
          query: async <R>(sql: string, params?: unknown[]) => ({ rows: (await tx.query<R>(sql, params)).rows }),
        };
        return fn(q);
      }),
  };
  await applySchema(db);
  await pg.exec(`
    CREATE ROLE app_user NOLOGIN;
    GRANT USAGE ON SCHEMA public TO app_user;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
  `);
  return { db, pg };
}

async function seedTenant(db: Db, id: string, name: string) {
  await db.transaction((tx) =>
    tx.query("INSERT INTO tenants (id, name, city, plan, approval_status) VALUES ($1, $2, 'Test', 'pro', 'approved')", [id, name]),
  );
}

async function expectAppError(p: Promise<unknown>, status: number, code: string) {
  await assert.rejects(p, (err: unknown) => {
    assert.ok(err instanceof AppError, `AppError bekleniyordu, gelen: ${String(err)}`);
    assert.equal(err.status, status);
    assert.equal(err.code, code);
    return true;
  });
}


let db: Db;
let pg: PGlite;
const TA = "t-a";
const TB = "t-b";

async function setup() {
  ({ db, pg } = await createTestDb());
  await seedTenant(db, TA, "Salon A");
  await seedTenant(db, TB, "Salon B");
}

const tests: Array<[string, () => Promise<void>]> = [];
const test = (name: string, fn: () => Promise<void>) => tests.push([name, fn]);

test("auth: login succeeds with the right password and fails otherwise", async () => {
  await createUser(db, "Owner@Example.com", "güçlü-şifre-1");
  const ok = await login(db, "owner@example.com", "güçlü-şifre-1");
  assert.ok(ok.token.length > 30);
  await expectAppError(login(db, "owner@example.com", "yanlış"), 401, "invalid_credentials");
  await expectAppError(login(db, "yok@example.com", "herhangi"), 401, "invalid_credentials");
});

test("auth: session token is resolvable, stored only as a hash, and revocable", async () => {
  await createUser(db, "staff@example.com", "şifre-123456");
  const { token, userId } = await login(db, "staff@example.com", "şifre-123456");
  assert.equal((await currentUser(db, token))?.id, userId);
  const raw = await db.transaction((tx) => tx.query<{ token_hash: string }>("SELECT token_hash FROM sessions"));
  assert.ok(raw.rows.every((r) => r.token_hash !== token), "düz token veritabanında olmamalı");
  await logout(db, token);
  assert.equal(await currentUser(db, token), null);
});

test("authz: membership is required; a user of tenant A is not a member of tenant B", async () => {
  const userId = await createUser(db, "a-owner@example.com", "şifre-abc-123");
  await db.transaction((tx) =>
    tx.query("INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, 'owner')", [TA, userId]),
  );
  assert.equal(await membershipRole(db, userId, TA), "owner");
  assert.equal(await membershipRole(db, userId, TB), null);
});

test("login: 5 failures lock the account, even with the right password", async () => {
  await createUser(db, "lock@example.com", "dogru-sifre-123");
  for (let i = 0; i < 5; i++) {
    await expectAppError(login(db, "lock@example.com", "yanlis-sifre", "ip-lock-1"), 401, "invalid_credentials");
  }
  await expectAppError(login(db, "lock@example.com", "dogru-sifre-123", "ip-lock-1"), 429, "too_many_attempts");
});

test("login: a success clears the email failure counter", async () => {
  await createUser(db, "reset-count@example.com", "dogru-sifre-456");
  for (let i = 0; i < 3; i++) await expectAppError(login(db, "reset-count@example.com", "x", "ip-cnt-1"), 401, "invalid_credentials");
  await login(db, "reset-count@example.com", "dogru-sifre-456", "ip-cnt-1");
  for (let i = 0; i < 3; i++) await expectAppError(login(db, "reset-count@example.com", "x", "ip-cnt-2"), 401, "invalid_credentials");
  await login(db, "reset-count@example.com", "dogru-sifre-456", "ip-cnt-2");
});

test("signup: creates a tenant with the user as owner and rejects duplicates", async () => {
  const r = await signup(db, { email: "yeni@ornek.com", password: "cok-guclu-sifre", tenantName: "Yeni Salon", city: "Bursa", district: "Nilüfer", ownerName: "Ayşe Yılmaz", sector: "sac-makyaj" }, "ip-su-1");
  assert.equal(await membershipRole(db, r.userId, r.tenantId), "owner");
  assert.ok((await currentUser(db, r.token))?.id === r.userId);
  await expectAppError(
    signup(db, { email: "yeni@ornek.com", password: "cok-guclu-sifre", tenantName: "Başka", city: "Bursa", district: "Nilüfer", ownerName: "Ayşe Yılmaz", sector: "sac-makyaj" }, "ip-su-2"),
    409,
    "email_taken",
  );
});

test("signup: weak password and bad fields are rejected", async () => {
  await expectAppError(
    signup(db, { email: "zayif@ornek.com", password: "kisa", tenantName: "Salon", city: "Bursa", district: "Nilüfer", ownerName: "Ayşe Yılmaz", sector: "sac-makyaj" }, "ip-su-3"),
    422,
    "validation",
  );
  await expectAppError(
    signup(db, { email: "gecersiz", password: "cok-guclu-sifre", tenantName: "Salon", city: "Bursa", district: "Nilüfer", ownerName: "Ayşe Yılmaz", sector: "sac-makyaj" }, "ip-su-4"),
    422,
    "validation",
  );
});

test("signup: repeated attempts from one IP are throttled", async () => {
  for (let i = 0; i < 5; i++) {
    await expectAppError(
      signup(db, { email: `spam${i}@ornek.com`, password: "kisa", tenantName: "Salon", city: "Bursa", district: "Nilüfer", ownerName: "Ayşe Yılmaz", sector: "sac-makyaj" }, "ip-spam"),
      422,
      "validation",
    );
  }
  await expectAppError(
    signup(db, { email: "spam9@ornek.com", password: "cok-guclu-sifre", tenantName: "Salon", city: "Bursa", district: "Nilüfer", ownerName: "Ayşe Yılmaz", sector: "sac-makyaj" }, "ip-spam"),
    429,
    "too_many_attempts",
  );
});

test("reset: unknown email is silent and queues nothing", async () => {
  const before = await db.transaction((tx) => tx.query<{ n: string }>("SELECT count(*)::text AS n FROM email_outbox"));
  await requestPasswordReset(db, "yok-boyle-biri@ornek.com", "http://localhost:3000");
  const after = await db.transaction((tx) => tx.query<{ n: string }>("SELECT count(*)::text AS n FROM email_outbox"));
  assert.equal(after.rows[0].n, before.rows[0].n);
});

test("reset: token is single-use, revokes sessions, and the new password works", async () => {
  await createUser(db, "sifre-sifirla@example.com", "eski-sifre-1234");
  const { token: sess } = await login(db, "sifre-sifirla@example.com", "eski-sifre-1234", "ip-rs-1");
  await requestPasswordReset(db, "sifre-sifirla@example.com", "http://localhost:3000");
  const mail = await db.transaction((tx) => tx.query<{ body: string }>("SELECT body FROM email_outbox WHERE to_address = 'sifre-sifirla@example.com'"));
  const token = /token=([A-Za-z0-9_-]+)/.exec(mail.rows[0].body)?.[1];
  assert.ok(token, "e-postada jeton olmalı");

  await confirmPasswordReset(db, token, "yeni-sifre-12345");
  assert.equal(await currentUser(db, sess), null, "eski oturum iptal edilmeli");
  await expectAppError(confirmPasswordReset(db, token, "baska-sifre-123"), 422, "invalid_token");
  await login(db, "sifre-sifirla@example.com", "yeni-sifre-12345", "ip-rs-2");
  await expectAppError(login(db, "sifre-sifirla@example.com", "eski-sifre-1234", "ip-rs-3"), 401, "invalid_credentials");
});

test("reset: an expired token is rejected", async () => {
  await createUser(db, "suresi@example.com", "eski-sifre-999x");
  await requestPasswordReset(db, "suresi@example.com", "http://localhost:3000");
  const mail = await db.transaction((tx) => tx.query<{ body: string }>("SELECT body FROM email_outbox WHERE to_address = 'suresi@example.com'"));
  const token = /token=([A-Za-z0-9_-]+)/.exec(mail.rows[0].body)![1];
  await db.transaction((tx) => tx.query("UPDATE password_resets SET expires_at = now() - interval '1 minute'"));
  await expectAppError(confirmPasswordReset(db, token, "yeni-sifre-999x"), 422, "invalid_token");
});

test("audit: updates and deletes are rejected by the database, even for the app role", async () => {
  // Silme ve güncelleme yalnızca satır varken tetiklenir; önce bir denetim satırı yazılır.
  await withTenant(db, TA, (tx) => audit(tx, TA, undefined, "seed.test", null));
  await assert.rejects(
    withTenant(db, TA, (tx) => tx.query("DELETE FROM audit_events")),
    /append-only/i,
  );
  await assert.rejects(
    withTenant(db, TA, (tx) => tx.query("UPDATE audit_events SET action = 'tahrif'")),
    /append-only/i,
  );
});

test("csrf: mutations need JSON and a same-origin Origin header", async () => {
  const mk = (method: string, headers: Record<string, string>) => new Request("http://app.test/api/x", { method, headers });
  assertSameOrigin(mk("GET", {}));
  assertSameOrigin(mk("POST", { "content-type": "application/json", host: "app.test", origin: "http://app.test" }));
  assert.throws(() => assertSameOrigin(mk("POST", { "content-type": "application/json", host: "app.test", origin: "https://kotu.example" })), (e: unknown) => e instanceof AppError && e.status === 403);
  assert.throws(() => assertSameOrigin(mk("POST", { "content-type": "text/plain", host: "app.test" })), (e: unknown) => e instanceof AppError && e.status === 415);
});

test("transactions: a failing change leaves no half-written audit line", async () => {
  const before = (await listAudit(db, TA)).length;
  await assert.rejects(
    withTenant(db, TA, async (tx) => {
      await audit(tx, TA, "x", "deneme.islem", null, {});
      throw new Error("işlem bozuldu");
    }),
  );
  assert.equal((await listAudit(db, TA)).length, before, "başarısız işlemin denetim satırı kalmamalı");
});

test("security: client IP headers are ignored unless TRUST_PROXY=1", async () => {
  const req = new Request("http://app.test/x", { headers: { "x-real-ip": "9.9.9.9", "x-forwarded-for": "8.8.8.8" } });
  delete process.env.TRUST_PROXY;
  assert.equal(clientIp(req), null, "spoofable başlıklara güvenilmemeli");
  process.env.TRUST_PROXY = "1";
  assert.equal(clientIp(req), "8.8.8.8");
  delete process.env.TRUST_PROXY;
});

// ---------- Çekirdek veri kuralları ----------
test("RLS: services are visible only to their own tenant; without context nothing is visible", async () => {
  await withTenant(db, TA, (tx) => tx.query("INSERT INTO services (id, tenant_id, name, duration_min) VALUES ('rls-a', $1, 'Saç kesimi', 60)", [TA]));
  assert.equal((await listServices(db, TB)).length, 0);
  assert.equal((await listServices(db, TA)).length, 1);
  const none = await db.transaction((tx) => tx.query<{ n: string }>("SELECT count(*)::text AS n FROM services"));
  assert.equal(none.rows[0].n, "0", "kiracı bağlamı yokken satır dönmemeli");
});

test("RLS: a tenant cannot insert a service for another tenant", async () => {
  await assert.rejects(
    withTenant(db, TA, (tx) => tx.query("INSERT INTO services (id, tenant_id, name, duration_min) VALUES ('rls-x', $1, 'Kaçak', 30)", [TB])),
  );
});

test("workspace: services and staff are tenant-scoped and validated", async () => {
  await addService(db, TA, { name: "Fön", priceTl: 200, durationMin: 30 });
  await addStaff(db, TA, { name: "Zeynep Aydın", role: "Kuaför" });
  assert.equal((await listStaff(db, TA)).length, 1);
  assert.equal((await listStaff(db, TB)).length, 0);
  await expectAppError(addService(db, TA, { name: "x", durationMin: 0 }), 422, "validation");
  await expectAppError(addStaff(db, TA, { name: "" }), 422, "validation");
});

test("audit: service changes are recorded with the actor, visible only to their tenant", async () => {
  await addService(db, TA, { name: "Makyaj", durationMin: 60 }, "actor-1");
  const mine = await listAudit(db, TA);
  assert.ok(mine.some((e) => e.action === "service.add" && e.actor_user_id === "actor-1"));
  const theirs = await listAudit(db, TB);
  assert.ok(!theirs.some((e) => JSON.stringify(e).includes("Makyaj")));
});

test("signup: a randevu sector is required and stored; an unknown sector is rejected", async () => {
  const ok = await signup(db, { email: "sek-ok@test.com", password: "Guclu-Parola-1", tenantName: "Sektörlü", city: "Ankara", district: "Çankaya", ownerName: "Ayşe Yılmaz", sector: "fotografci" });
  const row = await db.transaction((tx) => tx.query<{ sector: string }>("SELECT sector FROM tenants WHERE id = $1", [ok.tenantId]));
  assert.equal(row.rows[0].sector, "fotografci");
  await expectAppError(signup(db, { email: "sek-yok@test.com", password: "Guclu-Parola-1", tenantName: "Sektörsüz", city: "Ankara", district: "Çankaya", ownerName: "Ayşe Yılmaz" }), 422, "validation");
  await expectAppError(signup(db, { email: "sek-bad@test.com", password: "Guclu-Parola-1", tenantName: "Yanlış", city: "Ankara", district: "Çankaya", ownerName: "Ayşe Yılmaz", sector: "x" }), 422, "validation");
});




// ---------- Randevu ----------
const APPT_DATE = "2030-05-14"; // gelecekte bir tarih; çalışma saatleri 09:00–20:00
const PHONE = "05321234567";

// Kiracı, yayın durumu, bir hizmet ve belirtilen sayıda personel oluşturur.
async function seedBookable(id: string, staffCount: number, published = true): Promise<{ serviceId: string; staffIds: string[] }> {
  await seedTenant(db, id, `Randevu ${id}`);
  return withTenant(db, id, async (tx) => {
    const serviceId = `svc-${id}`;
    await tx.query("INSERT INTO services (id, tenant_id, name, price_tl, duration_min) VALUES ($1, $2, 'Saç kesimi', 500, 60)", [serviceId, id]);
    const staffIds: string[] = [];
    for (let i = 0; i < staffCount; i++) {
      const sid = `st-${id}-${i}`;
      await tx.query("INSERT INTO staff (id, tenant_id, name) VALUES ($1, $2, $3)", [sid, id, `Personel ${i + 1}`]);
      staffIds.push(sid);
    }
    await tx.query("INSERT INTO tenant_profiles (tenant_id, published) VALUES ($1, $2)", [id, published]);
    return { serviceId, staffIds };
  });
}

const appt = (serviceId: string, time: string, extra: Record<string, unknown> = {}) => ({
  serviceId,
  date: APPT_DATE,
  time,
  customerName: "Ayşe Yılmaz",
  customerPhone: PHONE,
  ...extra,
});

const slotAt = (slots: Array<{ time: string; available: boolean }>, time: string) => slots.find((s) => s.time === time)!;

test("appointments: slots cover opening hours in 30-minute steps; the last start fits before closing", async () => {
  const { serviceId } = await seedBookable("appt-1", 1);
  const slots = await getSlots(db, "appt-1", { serviceId, date: APPT_DATE, publicOnly: true });
  assert.equal(slots.length, 21, "09:00..19:00 arası 21 başlangıç");
  assert.equal(slots[0].time, "09:00");
  assert.equal(slots[slots.length - 1].time, "19:00");
  assert.ok(slots.every((s) => s.available));
});

test("appointments: a booked slot is unavailable (overlaps included) and a second booking there is refused", async () => {
  const { serviceId } = await seedBookable("appt-2", 1);
  await createAppointment(db, "appt-2", appt(serviceId, "10:00"), { publicBooking: true });
  const slots = await getSlots(db, "appt-2", { serviceId, date: APPT_DATE, publicOnly: true });
  assert.equal(slotAt(slots, "10:00").available, false);
  assert.equal(slotAt(slots, "10:30").available, false, "60 dk'lık hizmet 10:30'da çakışır");
  assert.equal(slotAt(slots, "11:00").available, true, "bitişe değen slot serbesttir");
  await expectAppError(createAppointment(db, "appt-2", appt(serviceId, "10:00"), { publicBooking: true }), 409, "slot_taken");
});

test("appointments: with two staff, two bookings at the same time both succeed and a third is refused", async () => {
  const { serviceId, staffIds } = await seedBookable("appt-3", 2);
  const first = await createAppointment(db, "appt-3", appt(serviceId, "10:00"), { publicBooking: true });
  const second = await createAppointment(db, "appt-3", appt(serviceId, "10:00", { customerName: "Zeynep Kaya" }), { publicBooking: true });
  assert.notEqual(first.staffId, second.staffId, "iki randevu farklı personele atanmalı");
  assert.ok(staffIds.includes(first.staffId!) && staffIds.includes(second.staffId!));
  await expectAppError(createAppointment(db, "appt-3", appt(serviceId, "10:00", { customerName: "Elif Demir" }), { publicBooking: true }), 409, "slot_taken");
});

test("appointments: an explicitly chosen staff member cannot be double-booked, others remain free", async () => {
  const { serviceId, staffIds } = await seedBookable("appt-4", 2);
  await createAppointment(db, "appt-4", appt(serviceId, "10:00", { staffId: staffIds[0] }), { publicBooking: true });
  await expectAppError(createAppointment(db, "appt-4", appt(serviceId, "10:00", { staffId: staffIds[0] }), { publicBooking: true }), 409, "slot_taken");
  const other = await createAppointment(db, "appt-4", appt(serviceId, "10:00", { staffId: staffIds[1] }), { publicBooking: true });
  assert.equal(other.staffId, staffIds[1]);
});

test("appointments: off-grid times, times outside opening hours, past dates and bad phones are rejected", async () => {
  const { serviceId } = await seedBookable("appt-5", 1);
  const ok = { publicBooking: true };
  await expectAppError(createAppointment(db, "appt-5", appt(serviceId, "09:15"), ok), 422, "validation"); // adım dışı
  await expectAppError(createAppointment(db, "appt-5", appt(serviceId, "08:30"), ok), 422, "validation"); // açılıştan önce
  await expectAppError(createAppointment(db, "appt-5", appt(serviceId, "19:30"), ok), 422, "validation"); // kapanışı aşar
  await expectAppError(createAppointment(db, "appt-5", appt(serviceId, "10:00", { date: "2020-01-01" }), ok), 422, "validation");
  await expectAppError(createAppointment(db, "appt-5", appt(serviceId, "10:00", { customerPhone: "123" }), ok), 422, "validation");
});

test("appointments: an unpublished business is invisible to public booking but still manageable by its members", async () => {
  const { serviceId } = await seedBookable("appt-6", 1, false);
  await expectAppError(getSlots(db, "appt-6", { serviceId, date: APPT_DATE, publicOnly: true }), 404, "not_found");
  await expectAppError(createAppointment(db, "appt-6", appt(serviceId, "10:00"), { publicBooking: true }), 404, "not_found");
  const created = await createAppointment(db, "appt-6", appt(serviceId, "10:00"), { publicBooking: false });
  assert.ok(created.id);
});

test("appointments: a business cannot see or cancel another business's appointments", async () => {
  const a = await seedBookable("appt-7", 1);
  await seedBookable("appt-8", 1);
  const created = await createAppointment(db, "appt-7", appt(a.serviceId, "10:00"), { publicBooking: true });
  assert.equal((await listAppointments(db, "appt-8", APPT_DATE)).length, 0);
  await expectAppError(cancelAppointment(db, "appt-8", created.id), 404, "not_found");
  const mine = await listAppointments(db, "appt-7", APPT_DATE);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].status, "onaylandi", "başka kiracı iptal edemez");
});

test("appointments: cancelling frees the slot; a cancelled appointment cannot be cancelled again", async () => {
  const { serviceId } = await seedBookable("appt-9", 1);
  const first = await createAppointment(db, "appt-9", appt(serviceId, "10:00"), { publicBooking: true });
  await cancelAppointment(db, "appt-9", first.id);
  const slots = await getSlots(db, "appt-9", { serviceId, date: APPT_DATE, publicOnly: true });
  assert.equal(slotAt(slots, "10:00").available, true);
  await createAppointment(db, "appt-9", appt(serviceId, "10:00", { customerName: "Mert Şahin" }), { publicBooking: true });
  await expectAppError(cancelAppointment(db, "appt-9", first.id), 404, "not_found");
});

test("appointments: the audit trail records the change without customer name or phone", async () => {
  const { serviceId } = await seedBookable("appt-10", 1);
  const created = await createAppointment(db, "appt-10", appt(serviceId, "10:00"), { publicBooking: true });
  const rows = await listAudit(db, "appt-10");
  const entry = rows.find((r) => r.action === "appointment.create" && r.target === created.id);
  assert.ok(entry, "denetim satırı yazılmalı");
  const text = JSON.stringify(entry);
  assert.ok(!text.includes(PHONE) && !text.includes("Ayşe"), "müşteri verisi denetim kaydına girmemeli");
});

// ---------- Sektörler ve müşteri randevu sayfası ----------
async function setSector(id: string, sector: string | null) {
  await db.transaction((tx) => tx.query("UPDATE tenants SET sector = $2 WHERE id = $1", [id, sector]));
}

test("sectors: four keys, each with a label, and the database rejects an unknown sector", async () => {
  assert.equal(SECTOR_KEYS.length, 4);
  assert.equal(new Set(SECTOR_KEYS).size, 4);
  for (const k of SECTOR_KEYS) assert.ok(SECTORS[k].label.length > 0);
  await seedTenant(db, "sec-1", "Sektör testi");
  await assert.rejects(setSector("sec-1", "bilinmeyen"));
  await setSector("sec-1", "sac-makyaj");
});

test("listing: a published business with a sector appears in its sector list; unpublished ones do not", async () => {
  const { serviceId } = await seedBookable("list-1", 1, true);
  await setSector("list-1", "sac-makyaj");
  await saveProfile(db, "list-1", { published: true, description: "Şehrin merkezinde." });
  const listed = await listSectorListings(db, "sac-makyaj");
  assert.ok(listed.some((l) => l.tenantId === "list-1" && l.description === "Şehrin merkezinde."));
  assert.ok(!(await listSectorListings(db, "fotografci")).some((l) => l.tenantId === "list-1"), "başka sektörde görünmemeli");
  await saveProfile(db, "list-1", { published: false });
  assert.ok(!(await listSectorListings(db, "sac-makyaj")).some((l) => l.tenantId === "list-1"), "yayından kalkınca gizlenmeli");
  assert.ok(serviceId);
});

test("booking page: shows services and staff only for a published business with a sector", async () => {
  const { serviceId, staffIds } = await seedBookable("page-1", 2, true);
  assert.equal(await getBookingPage(db, "page-1"), null, "sektör yoksa sayfa açılmaz");
  await setSector("page-1", "dugun-salonu");
  const page = await getBookingPage(db, "page-1");
  assert.ok(page);
  assert.equal(page!.sector, "dugun-salonu");
  assert.equal(page!.services.length, 1);
  assert.equal(page!.services[0].id, serviceId);
  assert.deepEqual(page!.staff.map((s) => s.id), staffIds);
  await seedBookable("page-2", 0, false);
  await setSector("page-2", "dugun-salonu");
  assert.equal(await getBookingPage(db, "page-2"), null, "yayında olmayan işletme açılmaz");
});


// ---------- Hatırlatmalar ----------
test("reminders: upcoming appointments are queued once, cancelled and far-future ones are not", async () => {
  const { queueReminders, listQueuedReminders } = await import("../src/lib/reminders");
  const { serviceId } = await seedBookable("rem-1", 1, true);
  await setSector("rem-1", "sac-makyaj");
  const now = new Date("2030-05-13T09:00:00Z");
  const near = await createAppointment(db, "rem-1", appt(serviceId, "10:00"), { publicBooking: true });
  const cancelled = await createAppointment(db, "rem-1", appt(serviceId, "11:00", { customerName: "İptal Eden" }), { publicBooking: true });
  await cancelAppointment(db, "rem-1", cancelled.id);
  await createAppointment(db, "rem-1", appt(serviceId, "10:00", { date: "2030-05-16", customerName: "Uzak Müşteri" }), { publicBooking: true });
  assert.equal(await queueReminders(db, "rem-1", { now }), 1, "yalnızca 24 saat içindeki onaylı randevu");
  assert.equal(await queueReminders(db, "rem-1", { now }), 0, "ikinci çağrı çoğaltmamalı");
  const items = await listQueuedReminders(db, "rem-1");
  assert.equal(items.length, 1);
  assert.equal(items[0].customerName, "Ayşe Yılmaz");
  assert.ok(items[0].link.startsWith("https://wa.me/905321234567?text="));
  assert.ok(decodeURIComponent(items[0].link).includes("Merhaba Ayşe"));
  assert.ok(near.id);
});

test("reminders: marking as sent removes it from the queue, is audited, and is tenant-scoped", async () => {
  const { queueReminders, listQueuedReminders, setReminderStatus } = await import("../src/lib/reminders");
  const { serviceId } = await seedBookable("rem-2", 1, true);
  await seedBookable("rem-3", 1, true);
  await createAppointment(db, "rem-2", appt(serviceId, "10:00"), { publicBooking: true });
  await queueReminders(db, "rem-2", { now: new Date("2030-05-13T09:00:00Z") });
  const [item] = await listQueuedReminders(db, "rem-2");
  await expectAppError(setReminderStatus(db, "rem-3", item.id, "sent"), 404, "not_found");
  await setReminderStatus(db, "rem-2", item.id, "sent", "actor-2");
  assert.equal((await listQueuedReminders(db, "rem-2")).length, 0);
  const audit2 = await listAudit(db, "rem-2");
  assert.ok(audit2.some((e) => e.action === "reminder.sent" && e.actor_user_id === "actor-2"));
  await expectAppError(setReminderStatus(db, "rem-2", item.id, "bilinmeyen"), 422, "validation");
});

test("staff: a member with upcoming appointments cannot be deleted; a free one can", async () => {
  const { deleteStaff, addStaff, listStaff } = await import("../src/lib/workspace");
  const { serviceId, staffIds } = await seedBookable("staff-del", 1, true);
  await createAppointment(db, "staff-del", appt(serviceId, "10:00", { staffId: staffIds[0] }), { publicBooking: true });
  await expectAppError(deleteStaff(db, "staff-del", staffIds[0]), 409, "staff_has_appointments");
  await addStaff(db, "staff-del", { name: "Boş Personel" });
  const free = (await listStaff(db, "staff-del")).find((x) => x.name === "Boş Personel")!;
  await deleteStaff(db, "staff-del", free.id);
  assert.equal((await listStaff(db, "staff-del")).length, 1);
});

// ---------- Çalışma saatleri ----------
test("working hours: each business sets its own hours; slots and bookings follow them", async () => {
  const { serviceId } = await seedBookable("hours-1", 1, true);
  await saveProfile(db, "hours-1", { published: true, opensAt: "10:00", closesAt: "18:00" });
  const slots = await getSlots(db, "hours-1", { serviceId, date: APPT_DATE, publicOnly: true });
  assert.equal(slots[0].time, "10:00");
  assert.equal(slots[slots.length - 1].time, "17:00", "60 dk'lık hizmet 18:00'de biter");
  assert.equal(slots.length, 15);
  await expectAppError(createAppointment(db, "hours-1", appt(serviceId, "09:00"), { publicBooking: true }), 422, "validation");
  await expectAppError(createAppointment(db, "hours-1", appt(serviceId, "17:30"), { publicBooking: true }), 422, "validation");
  const ok = await createAppointment(db, "hours-1", appt(serviceId, "17:00"), { publicBooking: true });
  assert.ok(ok.id, "kapanıştan önce biten son randevu kabul edilmeli");
});

test("working hours: invalid values are rejected with field names", async () => {
  await seedBookable("hours-2", 1, true);
  await expectAppError(saveProfile(db, "hours-2", { opensAt: "18:00", closesAt: "10:00" }), 422, "validation");
  await expectAppError(saveProfile(db, "hours-2", { opensAt: "10:15" }), 422, "validation");
  await expectAppError(saveProfile(db, "hours-2", { closesAt: "25:00" }), 422, "validation");
});

// ---------- Gün bazlı çalışma saatleri ----------
const weekdayIndex = (date: string) => new Date(`${date}T12:00:00+03:00`).getUTCDay();
const weekWith = (date: string, entry: Record<string, unknown> | null) =>
  Array.from({ length: 7 }, (_, i) => (i === weekdayIndex(date) ? entry : { on: true, opensAt: "09:00", closesAt: "20:00" }));

test("day hours: a closed day has no slots and refuses bookings", async () => {
  const { serviceId } = await seedBookable("day-1", 1, true);
  await saveProfile(db, "day-1", { published: true, dayHours: weekWith(APPT_DATE, { on: false }) });
  assert.equal((await getSlots(db, "day-1", { serviceId, date: APPT_DATE, publicOnly: true })).length, 0);
  await expectAppError(createAppointment(db, "day-1", appt(serviceId, "10:00"), { publicBooking: true }), 422, "validation");
  const nextDay = "2030-05-15";
  assert.ok((await getSlots(db, "day-1", { serviceId, date: nextDay, publicOnly: true })).length > 0, "diğer günler açık kalmalı");
});

test("day hours: a custom window applies only to its weekday", async () => {
  const { serviceId } = await seedBookable("day-2", 1, true);
  await saveProfile(db, "day-2", { published: true, dayHours: weekWith(APPT_DATE, { on: true, opensAt: "10:00", closesAt: "12:00" }) });
  const slots = await getSlots(db, "day-2", { serviceId, date: APPT_DATE, publicOnly: true });
  assert.deepEqual(slots.map((s) => s.time), ["10:00", "10:30", "11:00"]);
  await expectAppError(createAppointment(db, "day-2", appt(serviceId, "09:00"), { publicBooking: true }), 422, "validation");
  await expectAppError(createAppointment(db, "day-2", appt(serviceId, "11:30"), { publicBooking: true }), 422, "validation");
  const ok = await createAppointment(db, "day-2", appt(serviceId, "11:00"), { publicBooking: true });
  assert.ok(ok.id);
  assert.ok((await getSlots(db, "day-2", { serviceId, date: "2030-05-15", publicOnly: true })).some((s) => s.time === "09:00"));
});

test("day hours: invalid day entries are rejected", async () => {
  await seedBookable("day-3", 1, true);
  await expectAppError(saveProfile(db, "day-3", { dayHours: [{ on: false }] }), 422, "validation");
  await expectAppError(saveProfile(db, "day-3", { dayHours: weekWith(APPT_DATE, { on: true, opensAt: "18:00", closesAt: "10:00" }) }), 422, "validation");
});

// ---------- Müşteriler ----------
test("customers: appointments are grouped by phone, scoped to the business, with history", async () => {
  const { listCustomers, getCustomerDetail } = await import("../src/lib/customers");
  const { serviceId } = await seedBookable("cust-1", 1, true);
  await seedBookable("cust-2", 1, true);
  await createAppointment(db, "cust-1", appt(serviceId, "10:00"), { publicBooking: true });
  await createAppointment(db, "cust-1", appt(serviceId, "13:00", { customerName: "Ayşe Yılmaz Güncel" }), { publicBooking: true });
  await createAppointment(db, "cust-1", appt(serviceId, "15:00", { customerName: "Başka Biri", customerPhone: "05320000001" }), { publicBooking: true });
  const list = await listCustomers(db, "cust-1");
  assert.equal(list.length, 2);
  const ayse = list.find((c) => c.phone === "905321234567")!;
  assert.equal(ayse.total, 2);
  assert.equal(ayse.name, "Ayşe Yılmaz Güncel", "en son kullanılan ad");
  assert.equal((await listCustomers(db, "cust-2")).length, 0, "başka işletmenin müşterisi görünmemeli");
  assert.equal((await getCustomerDetail(db, "cust-1", "905321234567"))!.history.length, 2);
  assert.equal(await getCustomerDetail(db, "cust-2", "905321234567"), null, "başka işletmenin müşterisi açılmamalı");
});

// ---------- Randevu sonucu ----------
test("outcomes: an approved appointment can be marked completed or no-show; cancelled ones cannot", async () => {
  const { setAppointmentOutcome } = await import("../src/lib/appointments");
  const { serviceId } = await seedBookable("out-1", 1, true);
  const a = await createAppointment(db, "out-1", appt(serviceId, "10:00"), { publicBooking: true });
  const b = await createAppointment(db, "out-1", appt(serviceId, "12:00", { customerName: "Gelmeyen Müşteri" }), { publicBooking: true });
  await setAppointmentOutcome(db, "out-1", a.id, "tamamlandi", "actor-3");
  await setAppointmentOutcome(db, "out-1", b.id, "gelmedi", "actor-3");
  const rows = await listAppointments(db, "out-1", APPT_DATE);
  assert.equal(rows.find((r) => r.id === a.id)!.status, "tamamlandi");
  assert.equal(rows.find((r) => r.id === b.id)!.status, "gelmedi");
  await expectAppError(setAppointmentOutcome(db, "out-1", a.id, "tamamlandi"), 404, "not_found");
  await expectAppError(setAppointmentOutcome(db, "out-1", a.id, "iptal"), 422, "validation");
  const c = await createAppointment(db, "out-1", appt(serviceId, "15:00", { customerName: "İptal Olan" }), { publicBooking: true });
  await cancelAppointment(db, "out-1", c.id);
  await expectAppError(setAppointmentOutcome(db, "out-1", c.id, "gelmedi"), 404, "not_found");
});

// ---------- Hizmet ve personel düzenleme ----------
test("edit: services and staff can be updated, validated, and are tenant-scoped", async () => {
  const { updateService, updateStaff, addService, listServices, addStaff, listStaff } = await import("../src/lib/workspace");
  await seedBookable("edit-1", 0, true);
  await seedBookable("edit-2", 0, true);
  await addService(db, "edit-1", { name: "Eski ad", priceTl: 100, durationMin: 30 });
  await addStaff(db, "edit-1", { name: "Eski Personel", role: "A" });
  const svc = (await listServices(db, "edit-1"))[0];
  const st = (await listStaff(db, "edit-1"))[0];
  await updateService(db, "edit-1", svc.id, { name: "Yeni ad", priceTl: 250, durationMin: 45 });
  await updateStaff(db, "edit-1", st.id, { name: "Yeni Personel", role: "B" });
  const s2 = (await listServices(db, "edit-1"))[0];
  assert.equal(s2.name, "Yeni ad");
  assert.equal(s2.durationMin, 45);
  assert.equal((await listStaff(db, "edit-1"))[0].role, "B");
  await expectAppError(updateService(db, "edit-2", svc.id, { name: "Kaçak", durationMin: 30 }), 404, "not_found");
  await expectAppError(updateService(db, "edit-1", svc.id, { name: "x", durationMin: 0 }), 422, "validation");
  await expectAppError(updateStaff(db, "edit-1", st.id, { name: "" }), 422, "validation");
});

// ---------- Ekip üyeleri ----------
test("members: invite creates a staff membership and queues a set-password email; owner cannot be removed", async () => {
  const { inviteMember, listMembers, removeMember } = await import("../src/lib/members");
  const { signup } = await import("../src/lib/auth");
  const own = await signup(db, { email: "sahip-ekip@test.com", password: "Guclu-Parola-1", tenantName: "Ekipli", city: "Ankara", district: "Çankaya", ownerName: "Ayşe Yılmaz", sector: "sac-makyaj" });
  await inviteMember(db, own.tenantId, "calisan@test.com", "http://app.test", own.userId);
  const members = await listMembers(db, own.tenantId);
  assert.equal(members.length, 2);
  assert.equal(members.find((m) => m.email === "calisan@test.com")!.role, "staff");
  const mail = await db.transaction((tx) => tx.query<{ n: string }>("SELECT count(*)::text AS n FROM email_outbox WHERE to_address = 'calisan@test.com'"));
  assert.equal(mail.rows[0].n, "1", "parola belirleme e-postası kuyruğa girmeli");
  await expectAppError(inviteMember(db, own.tenantId, "calisan@test.com", "http://app.test", own.userId), 409, "already_member");
  await expectAppError(removeMember(db, own.tenantId, own.userId, own.userId), 422, "validation");
  const calisan = members.find((m) => m.email === "calisan@test.com")!;
  await removeMember(db, own.tenantId, calisan.userId, own.userId);
  assert.equal((await listMembers(db, own.tenantId)).length, 1);
});

// ---------- İstatistikler ----------
test("stats: outcomes, cancellations, no-show rate, and occupancy over a window", async () => {
  const { getStats } = await import("../src/lib/stats");
  const { setAppointmentOutcome } = await import("../src/lib/appointments");
  const { serviceId } = await seedBookable("stat-1", 1, true);
  const a = await createAppointment(db, "stat-1", appt(serviceId, "10:00"), { publicBooking: true });
  const b = await createAppointment(db, "stat-1", appt(serviceId, "12:00", { customerName: "Gelmedi Kişi" }), { publicBooking: true });
  const c = await createAppointment(db, "stat-1", appt(serviceId, "14:00", { customerName: "İptal Kişi" }), { publicBooking: true });
  await setAppointmentOutcome(db, "stat-1", a.id, "tamamlandi");
  await setAppointmentOutcome(db, "stat-1", b.id, "gelmedi");
  await cancelAppointment(db, "stat-1", c.id);
  const s = await getStats(db, "stat-1", 30, new Date("2030-05-20T12:00:00+03:00"));
  assert.equal(s.total, 3);
  assert.equal(s.completed, 1);
  assert.equal(s.noShow, 1);
  assert.equal(s.cancelled, 1);
  assert.equal(s.noShowRate, 0.5);
  assert.equal(s.bookedMin, 120, "iki aktif 60 dakikalık randevu");
  assert.ok(s.availableMin > 0, "çalışma dakikaları hesaplanmalı");
  assert.ok(s.occupancy > 0 && s.occupancy < 1);
  assert.equal(s.topServices[0].name, "Saç kesimi");
});

// ---------- Randevu taşıma ----------
test("reschedule: an appointment moves to a free slot, frees the old one, and conflicts are refused", async () => {
  const { rescheduleAppointment } = await import("../src/lib/appointments");
  const { serviceId } = await seedBookable("res-1", 1, true);
  const a = await createAppointment(db, "res-1", appt(serviceId, "10:00"), { publicBooking: true });
  await createAppointment(db, "res-1", appt(serviceId, "13:00", { customerName: "Dolu Kişi" }), { publicBooking: true });
  await rescheduleAppointment(db, "res-1", a.id, { date: APPT_DATE, time: "11:00" }, "actor-4");
  const slots = await getSlots(db, "res-1", { serviceId, date: APPT_DATE, publicOnly: true });
  assert.equal(slotAt(slots, "10:00").available, true, "eski saat serbest kalmalı");
  assert.equal(slotAt(slots, "11:00").available, false, "yeni saat dolu olmalı");
  await expectAppError(rescheduleAppointment(db, "res-1", a.id, { date: APPT_DATE, time: "13:00" }), 409, "slot_taken");
  await expectAppError(rescheduleAppointment(db, "res-1", a.id, { date: APPT_DATE, time: "10:15" }), 422, "validation");
});

// ---------- Müşteri notları ----------
test("customer notes: saved per business and per customer; other businesses cannot read them", async () => {
  const { saveCustomerNote, getCustomerNote } = await import("../src/lib/customers");
  await seedBookable("note-1", 0, true);
  await seedBookable("note-2", 0, true);
  await saveCustomerNote(db, "note-1", "905321234567", "Hassas cilt", "actor-5");
  assert.equal(await getCustomerNote(db, "note-1", "905321234567"), "Hassas cilt");
  assert.equal(await getCustomerNote(db, "note-2", "905321234567"), "", "başka işletme notu görmemeli");
  await saveCustomerNote(db, "note-1", "905321234567", "Güncel not");
  assert.equal(await getCustomerNote(db, "note-1", "905321234567"), "Güncel not");
  await expectAppError(saveCustomerNote(db, "note-1", "123", "x"), 422, "validation");
});

// ---------- Parola değiştirme ----------
test("password change: needs the current password, keeps this session, and revokes the others", async () => {
  const { changePassword, login, currentUser, hashToken } = await import("../src/lib/auth");
  await createUser(db, "parola-degis@test.com", "eski-parola-1234");
  const s1 = await login(db, "parola-degis@test.com", "eski-parola-1234");
  const s2 = await login(db, "parola-degis@test.com", "eski-parola-1234");
  await expectAppError(changePassword(db, s1.userId, "yanlis-parola", "yeni-parola-12345", hashToken(s1.token)), 422, "validation");
  await expectAppError(changePassword(db, s1.userId, "eski-parola-1234", "kisa", hashToken(s1.token)), 422, "validation");
  await changePassword(db, s1.userId, "eski-parola-1234", "yeni-parola-12345", hashToken(s1.token));
  assert.ok(await currentUser(db, s1.token), "bu oturum açık kalmalı");
  assert.equal(await currentUser(db, s2.token), null, "diğer oturum kapanmalı");
  await expectAppError(login(db, "parola-degis@test.com", "eski-parola-1234"), 401, "invalid_credentials");
  assert.ok(await login(db, "parola-degis@test.com", "yeni-parola-12345"));
});

// ---------- Rol bazlı yetkiler ----------
test("roles: owners can do everything; staff can only manage appointments and customers", async () => {
  const { can, assertCan } = await import("../src/lib/permissions");
  assert.ok(can("owner", "manage_catalog") && can("owner", "manage_members") && can("owner", "view_audit"));
  assert.ok(can("staff", "manage_appointments") && can("staff", "manage_customers"));
  for (const a of ["manage_catalog", "manage_profile", "manage_members", "view_audit"] as const) {
    assert.equal(can("staff", a), false, `personel ${a} yapamamalı`);
  }
  assert.equal(can("unknown", "manage_appointments"), false);
  assertCan("staff", "manage_appointments");
  await expectAppError(Promise.resolve().then(() => assertCan("staff", "manage_catalog")), 403, "forbidden");
});

test("roles: an invited member is staff and cannot be given owner powers by the invite flow", async () => {
  const { inviteMember, listMembers } = await import("../src/lib/members");
  const { signup } = await import("../src/lib/auth");
  const own = await signup(db, { email: "rol-sahip@test.com", password: "Guclu-Parola-1", tenantName: "Rolcü", city: "Ankara", district: "Çankaya", ownerName: "Ayşe Yılmaz", sector: "sac-makyaj" });
  await inviteMember(db, own.tenantId, "rol-uye@test.com", "http://app.test", own.userId);
  const uye = (await listMembers(db, own.tenantId)).find((m) => m.email === "rol-uye@test.com")!;
  assert.equal(uye.role, "staff");
});

// ---------- Kişisel kapsam ----------
test("personal scope: a staff member sees and changes only their own appointments", async () => {
  const { listCustomers } = await import("../src/lib/customers");
  const { serviceId, staffIds } = await seedBookable("sc-1", 2, true);
  const mine = await createAppointment(db, "sc-1", appt(serviceId, "10:00", { staffId: staffIds[0] }), { publicBooking: true });
  const theirs = await createAppointment(db, "sc-1", appt(serviceId, "11:00", { staffId: staffIds[1], customerName: "Diğer Personel Müşterisi", customerPhone: "05329990000" }), { publicBooking: true });
  const scopeA = { all: false as const, staffId: staffIds[0] };
  const visible = await listAppointments(db, "sc-1", APPT_DATE, scopeA);
  assert.deepEqual(visible.map((v) => v.id), [mine.id]);
  await expectAppError(cancelAppointment(db, "sc-1", theirs.id, "x", scopeA), 404, "not_found");
  await cancelAppointment(db, "sc-1", mine.id, "x", scopeA);
  const customers = await listCustomers(db, "sc-1", scopeA);
  assert.equal(customers.length, 1, "yalnızca kendi müşterisi görünmeli");
  assert.equal(customers[0].phone, "905321234567");
});

test("personal scope: a staff member without a linked staff record sees nothing and cannot write notes", async () => {
  const { serviceId } = await seedBookable("sc-2", 1, true);
  await createAppointment(db, "sc-2", appt(serviceId, "10:00"), { publicBooking: true });
  const none = { all: false as const, staffId: null };
  assert.equal((await listAppointments(db, "sc-2", APPT_DATE, none)).length, 0);
  const { saveCustomerNote } = await import("../src/lib/customers");
  await expectAppError(saveCustomerNote(db, "sc-2", "905321234567", "not", "x", none), 404, "not_found");
});

// ---------- Pasif personel ----------
test("staff: an inactive member is not assigned to new appointments", async () => {
  const { updateStaff, listStaff } = await import("../src/lib/workspace");
  const { serviceId, staffIds } = await seedBookable("act-1", 2, true);
  await updateStaff(db, "act-1", staffIds[0], { active: false });
  const a = await createAppointment(db, "act-1", appt(serviceId, "10:00"), { publicBooking: true });
  assert.equal(a.staffId, staffIds[1], "pasif personele atanmamalı");
  await expectAppError(createAppointment(db, "act-1", appt(serviceId, "11:00", { staffId: staffIds[0] }), { publicBooking: true }), 422, "validation");
  await updateStaff(db, "act-1", staffIds[0], { active: true });
  assert.equal((await listStaff(db, "act-1")).find((s) => s.id === staffIds[0])!.active, true);
});

// ---------- Müşteri silme ve birleştirme ----------
test("customer records: delete keeps appointments; merge moves appointments and profile to the target", async () => {
  const { saveCustomerProfile, saveCustomerNote, deleteCustomerRecord, mergeCustomers, getCustomerDetail, createCustomer } = await import("../src/lib/customers");
  const { serviceId } = await seedBookable("mg-1", 1, true);
  await createAppointment(db, "mg-1", appt(serviceId, "10:00", { customerName: "Kaynak Müşteri", customerPhone: "05321110011" }), { publicBooking: true });
  await createAppointment(db, "mg-1", appt(serviceId, "12:00", { customerName: "Hedef Müşteri", customerPhone: "05321110022" }), { publicBooking: true });
  await saveCustomerProfile(db, "mg-1", "905321110011", { name: "Kaynak Müşteri", email: "k@test.com" }, "a");
  await saveCustomerNote(db, "mg-1", "905321110011", "Kaynak notu", "a");
  await deleteCustomerRecord(db, "mg-1", "905321110011", "a");
  const afterDelete = await getCustomerDetail(db, "mg-1", "905321110011");
  assert.ok(afterDelete && afterDelete.history.length === 1, "randevu geçmişi korunmalı");
  assert.equal(afterDelete!.email, "", "profil bilgisi silinmeli");
  assert.equal(afterDelete!.note, "", "not silinmeli");

  await createCustomer(db, "mg-1", { name: "Hedef Müşteri", phone: "05321110022" }, "a");
  await mergeCustomers(db, "mg-1", "905321110022", "905321110011", "a").catch(() => undefined);
  await expectAppError(mergeCustomers(db, "mg-1", "905321110022", "905321110099", "a"), 404, "not_found");
  await expectAppError(mergeCustomers(db, "mg-1", "905321110022", "905321110022", "a"), 422, "validation");
  await mergeCustomers(db, "mg-1", "905321110022", "905321110011", "a");
  const merged = await getCustomerDetail(db, "mg-1", "905321110011");
  assert.equal(merged!.history.length, 2, "iki müşterinin randevuları birleşmeli");
  assert.equal(await getCustomerDetail(db, "mg-1", "905321110022"), null, "kaynak müşteri kalmamalı");
});

// ---------- Kasa ----------
test("ledger: completing an appointment records its service price once; expenses reduce the net", async () => {
  const { listLedger, addLedgerEntry } = await import("../src/lib/ledger");
  const { setAppointmentOutcome } = await import("../src/lib/appointments");
  const { serviceId, staffIds } = await seedBookable("lg-1", 1, true);
  const a = await createAppointment(db, "lg-1", appt(serviceId, "10:00"), { publicBooking: true });
  await setAppointmentOutcome(db, "lg-1", a.id, "tamamlandi", "x");
  const v1 = await listLedger(db, "lg-1", { donem: "tumu" });
  assert.equal(v1.entries.length, 1);
  assert.equal(v1.entries[0].kind, "gelir");
  assert.equal(v1.entries[0].amountTl, 500);
  assert.equal(v1.entries[0].receiptNo, "SS-0001");
  assert.equal(v1.summary.income, 500);
  await addLedgerEntry(db, "lg-1", { kind: "gider", category: "Malzeme", amountTl: 120, method: "kart", staffId: staffIds[0] }, "x");
  const v2 = await listLedger(db, "lg-1", { donem: "tumu" });
  assert.equal(v2.summary.expense, 120);
  assert.equal(v2.summary.net, 380);
  assert.equal((await listLedger(db, "lg-1", { donem: "tumu", sekme: "gider" })).entries.length, 1);
  assert.equal((await listLedger(db, "lg-1", { donem: "tumu", sekme: "personel" })).entries.length, 2, "personele bağlı gelir ve gider");
  assert.ok(v2.categories.includes("Malzeme"));
  await expectAppError(addLedgerEntry(db, "lg-1", { kind: "gelir", category: "", amountTl: 5 }), 422, "validation");
});

test("ledger: a service without a price records no income; members have no ledger permission", async () => {
  const { listLedger } = await import("../src/lib/ledger");
  const { can } = await import("../src/lib/permissions");
  const { setAppointmentOutcome } = await import("../src/lib/appointments");
  const { serviceId } = await seedBookable("lg-2", 1, true);
  await withTenant(db, "lg-2", (tx) => tx.query("UPDATE services SET price_tl = 0 WHERE tenant_id = 'lg-2'"));
  const a = await createAppointment(db, "lg-2", appt(serviceId, "10:00"), { publicBooking: true });
  await setAppointmentOutcome(db, "lg-2", a.id, "tamamlandi", "x");
  assert.equal((await listLedger(db, "lg-2", { donem: "tumu" })).entries.length, 0);
  assert.equal(can("staff", "view_ledger"), false);
  assert.equal(can("owner", "view_ledger"), true);
});

// ---------- Çok kalemli kasa kaydı ----------
test("ledger: a multi-item receipt shares one receipt number, links a customer, and keeps a past date", async () => {
  const { addLedgerEntry, listLedger } = await import("../src/lib/ledger");
  await seedBookable("lg-3", 0, true);
  await addLedgerEntry(db, "lg-3", { kind: "gelir", method: "kart", customerPhone: "05321234567", occurredAt: "2030-01-15", items: [{ name: "Cilt bakımı", amountTl: 300 }, { name: "Diğer", amountTl: "50" }] }, "x");
  const v = await listLedger(db, "lg-3", { donem: "tumu" });
  assert.equal(v.entries.length, 2);
  assert.ok(v.entries.every((e) => e.receiptNo === "SS-0001"), "aynı fiş no");
  assert.ok(v.entries.every((e) => e.customerPhone === "905321234567"), "müşteri bağlantısı");
  assert.equal(v.summary.income, 350);
  assert.ok(v.entries.every((e) => e.occurredAt.startsWith("2030-01-15")), "geçmiş tarih");
  await expectAppError(addLedgerEntry(db, "lg-3", { kind: "gider", items: [] }), 422, "validation");
});

// ---------- Personel ödemesi, ürün, personel filtresi ----------
test("ledger: per-item staff payments can be filtered by person; products are tenant-scoped", async () => {
  const { addLedgerEntry, listLedger } = await import("../src/lib/ledger");
  const { addProduct, listProducts } = await import("../src/lib/products");
  const { staffIds } = await seedBookable("lg-4", 2, true);
  await addLedgerEntry(db, "lg-4", { kind: "gider", method: "havale", items: [{ name: "Personel ödemesi · A", amountTl: 1000, staffId: staffIds[0] }, { name: "Kira", amountTl: 5000 }] }, "x");
  await addLedgerEntry(db, "lg-4", { kind: "gider", items: [{ name: "Personel ödemesi · B", amountTl: 800, staffId: staffIds[1] }] }, "x");
  const onlyA = await listLedger(db, "lg-4", { donem: "tumu", sekme: "personel", personelId: staffIds[0] });
  assert.equal(onlyA.entries.length, 1);
  assert.equal(onlyA.entries[0].amountTl, 1000);
  assert.equal((await listLedger(db, "lg-4", { donem: "tumu", sekme: "personel" })).entries.length, 2);
  assert.equal((await listLedger(db, "lg-4", { donem: "tumu", sekme: "gider" })).entries.length, 3);
  await expectAppError(addLedgerEntry(db, "lg-4", { kind: "gider", items: [{ name: "X", amountTl: 5, staffId: "yok" }] }), 422, "validation");
  await addProduct(db, "lg-4", { name: "Bakım kremi", priceTl: 250 }, "x");
  assert.equal((await listProducts(db, "lg-4")).length, 1);
  assert.equal((await listProducts(db, "lg-3")).length, 0, "ürünler kiracıya özel");
});

// ---------- Maaş ve prim planları ----------
test("payroll: salary and commission are generated once on the payment day; commission uses last month's staff income", async () => {
  const { savePlan, runDuePayroll, prevPeriod } = await import("../src/lib/payroll");
  const { addLedgerEntry, listLedger } = await import("../src/lib/ledger");
  const { staffIds } = await seedBookable("pay-1", 1, true);
  await savePlan(db, "pay-1", staffIds[0], { monthlySalaryTl: 10000, primPercent: 10, paymentDay: 5 }, "x");
  await addLedgerEntry(db, "pay-1", { kind: "gelir", occurredAt: "2030-04-10", items: [{ name: "Hizmet", amountTl: 2000, staffId: staffIds[0] }] }, "x");
  assert.equal(prevPeriod("2030-01"), "2029-12");
  assert.equal(await runDuePayroll(db, "pay-1", new Date("2030-05-04T12:00:00+03:00")), 0, "vade öncesi üretilmemeli");
  assert.equal(await runDuePayroll(db, "pay-1", new Date("2030-05-05T12:00:00+03:00")), 2, "maaş ve prim");
  assert.equal(await runDuePayroll(db, "pay-1", new Date("2030-05-06T12:00:00+03:00")), 0, "tekrar üretilmemeli");
  const v = await listLedger(db, "pay-1", { donem: "tumu", sekme: "gider" });
  assert.equal(v.entries.filter((e) => e.category === "Maaş").length, 1);
  const prim = v.entries.find((e) => e.category === "Prim")!;
  assert.equal(prim.amountTl, 200);
  assert.equal(prim.staffId, staffIds[0]);
  // Hakediş: Nisan = maaş 10.000 + prim %10 × 2.000; Nisan için otomatik ödenen yalnızca prim (maaş Mayıs dönemine yazıldı)
  const he = await import("../src/lib/staff-earnings");
  let e = await he.getStaffEarnings(db, "pay-1", staffIds[0], "2030-04");
  assert.deepEqual([e.incomeTl, e.primTl, e.earnedTl, e.paidTl, e.balanceTl], [2000, 200, 10200, 200, 10000]);
  await expectAppError(he.payStaff(db, "pay-1", staffIds[0], { period: "2030-13", amountTl: 10 }), 422, "validation");
  await expectAppError(he.payStaff(db, "pay-1", staffIds[0], { period: "2030-04", amountTl: 0 }), 422, "validation");
  await expectAppError(he.payStaff(db, "pay-1", "yok", { period: "2030-04", amountTl: 10 }), 404, "not_found");
  const pid = await he.payStaff(db, "pay-1", staffIds[0], { period: "2030-04", amountTl: "4000", method: "nakit", note: "avans" }, "x");
  e = await he.getStaffEarnings(db, "pay-1", staffIds[0], "2030-04");
  assert.deepEqual([e.paidTl, e.balanceTl], [4200, 6000]);
  assert.equal(e.payouts.find((x) => x.source === "elle")!.note, "avans");
  const v2 = await listLedger(db, "pay-1", { donem: "tumu", sekme: "gider" });
  assert.equal(v2.entries.filter((x) => x.category === "Hakediş" && x.staffId === staffIds[0]).length, 1, "kasaya gider yazılır");
  await he.deletePayout(db, "pay-1", pid, "x");
  assert.equal((await he.getStaffEarnings(db, "pay-1", staffIds[0], "2030-04")).balanceTl, 10000);
  assert.equal((await listLedger(db, "pay-1", { donem: "tumu", sekme: "gider" })).entries.filter((x) => x.category === "Hakediş").length, 0, "kasa kaydı da silinir");
  await expectAppError(he.getStaffEarnings(db, "pay-1", staffIds[0], "2030-4"), 422, "validation");
});

// ---------- İsteğe bağlı özellikler ----------
test("modules: defaults apply, owners can switch features, and data is kept when a feature is off", async () => {
  const { getModules, saveModules, defaultModules } = await import("../src/lib/modules");
  await seedBookable("mod-1", 0, true);
  await setSector("mod-1", "sac-makyaj");
  const before = await getModules(db, "mod-1");
  assert.equal(before.products, true, "ürünler varsayılan açık (randevuya ürün eklenir)");
  assert.equal(before.payroll, false, "maaş planları varsayılan kapalı");
  assert.equal(before.stats, true);
  const after = await saveModules(db, "mod-1", { stats: false, products: false, bilinmeyen: true }, "x");
  assert.equal(after.stats, false);
  assert.equal(after.products, false);
  assert.equal((await getModules(db, "mod-1")).stats, false, "değişiklik kalıcı olmalı");
  assert.equal(Object.keys(defaultModules()).includes("bilinmeyen"), false);
});

// ---------- İşletme profili ----------
test("business profile: logo, cover, contact, sector, gallery, and reviews are stored, validated, and scoped", async () => {
  const bp = await import("../src/lib/business-profile");
  const { listSectorListings } = await import("../src/lib/booking-public");
  await seedBookable("bp-1", 0, true);
  await seedBookable("bp-2", 0, true);
  const img = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  await bp.saveBusinessProfile(db, "bp-1", { logo: img, phone: "05321112233", address: "Merkez", sector: "sac-makyaj" }, "x");
  const p = await bp.getBusinessProfile(db, "bp-1");
  assert.equal(p!.logo, img);
  assert.equal(p!.phone, "05321112233");
  assert.equal(p!.address, "Merkez");
  assert.equal(p!.sector, "sac-makyaj");
  assert.equal(p!.cover, null, "kısmi güncelleme diğer alanları silmemeli");
  assert.equal((await bp.getBusinessProfile(db, "bp-2"))!.logo, null, "başka işletme etkilenmemeli");
  await expectAppError(bp.saveBusinessProfile(db, "bp-1", { logo: "javascript:alert(1)" }), 422, "validation");
  await expectAppError(bp.saveBusinessProfile(db, "bp-1", { sector: "bilinmeyen" }), 422, "validation");
  await bp.addGalleryPhoto(db, "bp-1", { image: img }, "x");
  const gid = (await bp.getBusinessProfile(db, "bp-1"))!.gallery[0].id;
  await bp.deleteGalleryPhoto(db, "bp-1", gid, "x");
  assert.equal((await bp.getBusinessProfile(db, "bp-1"))!.gallery.length, 0);
  await withTenant(db, "bp-1", (tx) => tx.query("INSERT INTO reviews (id, tenant_id, rating, body, customer_name) VALUES ('rv-1', 'bp-1', 4, 'İyi', 'Ayşe')"));
  await bp.setReviewStatus(db, "bp-1", "rv-1", "hidden", "x");
  assert.equal((await bp.getBusinessProfile(db, "bp-1"))!.rating.count, 0, "gizlenen yorum puana girmemeli");
  assert.ok((await listSectorListings(db, "sac-makyaj")).length >= 0);
});

test("public page: only published pages show, reviews start pending and count after approval", async () => {
  const bp = await import("../src/lib/business-profile");
  await seedBookable("pp-1", 0, true);
  await seedBookable("pp-2", 0, false);
  await setSector("pp-1", "sac-makyaj");
  await setSector("pp-2", "sac-makyaj");
  const page = await bp.getPublicBusinessPage(db, "pp-1");
  assert.ok(page, "yayındaki işletme sayfası dönmeli");
  assert.equal(page!.tenantId, "pp-1");
  assert.equal(page!.rating.count, 0);
  assert.equal(await bp.getPublicBusinessPage(db, "pp-2"), null, "yayında olmayan sayfa gösterilmemeli");
  assert.equal(await bp.getPublicBusinessPage(db, "yok-tenant"), null);
  await expectAppError(bp.addPublicReview(db, "pp-1", { name: "A", rating: 5 }), 422, "validation");
  await expectAppError(bp.addPublicReview(db, "pp-1", { name: "Ayşe", rating: 9 }), 422, "validation");
  await expectAppError(bp.addPublicReview(db, "pp-2", { name: "Ayşe", rating: 5 }), 404, "not_found");
  await bp.addPublicReview(db, "pp-1", { name: "Ayşe", rating: 4, body: "Harikaydı" });
  const before = await bp.getPublicBusinessPage(db, "pp-1");
  assert.equal(before!.reviews.length, 0, "bekleyen yorum yayınlanmamalı");
  assert.equal(before!.rating.count, 0, "bekleyen yorum puana girmemeli");
  const pending = await withTenant(db, "pp-1", (tx) => tx.query<{ id: string; status: string }>("SELECT id, status FROM reviews"));
  assert.equal(pending.rows[0].status, "pending");
  await bp.setReviewStatus(db, "pp-1", pending.rows[0].id, "shown", "x");
  const after = await bp.getPublicBusinessPage(db, "pp-1");
  assert.equal(after!.reviews.length, 1);
  assert.equal(after!.rating.count, 1);
  assert.equal(after!.rating.average, 4);
});

test("public page: services and prices can be hidden by the owner; rating breakdown counts shown reviews", async () => {
  const bp = await import("../src/lib/business-profile");
  await seedBookable("vis-1", 0, true);
  await setSector("vis-1", "sac-makyaj");
  let p = await bp.getPublicBusinessPage(db, "vis-1");
  assert.equal(p!.showServices, true, "varsayılan: hizmetler açık");
  assert.equal(p!.showPrices, true, "varsayılan: fiyatlar açık");
  await expectAppError(bp.saveBusinessProfile(db, "vis-1", { showPrices: "evet" }), 422, "validation");
  await bp.saveBusinessProfile(db, "vis-1", { showPrices: false }, "x");
  p = await bp.getPublicBusinessPage(db, "vis-1");
  assert.equal(p!.showPrices, false);
  assert.equal(p!.showServices, true, "kısmi güncelleme diğer bayrağı değiştirmemeli");
  assert.equal((await bp.getBusinessProfile(db, "vis-1"))!.showPrices, false);
  await withTenant(db, "vis-1", async (tx) => {
    await tx.query("INSERT INTO reviews (id, tenant_id, customer_name, rating, body, status) VALUES ('vr-1', 'vis-1', 'A', 5, '', 'shown'), ('vr-2', 'vis-1', 'B', 5, '', 'shown'), ('vr-3', 'vis-1', 'C', 2, '', 'shown'), ('vr-4', 'vis-1', 'D', 1, '', 'pending')");
  });
  p = await bp.getPublicBusinessPage(db, "vis-1");
  assert.deepEqual(p!.ratingBreakdown, [2, 0, 0, 1, 0], "yalnızca gösterilen yorumlar sayılır");
});

test("notifications: owner sees all counts, staff only their own, reviews are owner-only", async () => {
  const { getNotifications } = await import("../src/lib/notifications");
  const { staffIds } = await seedBookable("nt-1", 1, true);
  const today = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Istanbul" }).format(new Date());
  const start = new Date(`${today}T00:00:00+03:00`).getTime();
  const starts = new Date(start + 12 * 3600e3).toISOString();
  const ends = new Date(start + 13 * 3600e3).toISOString();
  await withTenant(db, "nt-1", async (tx) => {
    await tx.query("INSERT INTO appointments (id, tenant_id, service_id, service_name, staff_id, customer_name, customer_phone, starts_at, ends_at) VALUES ('nap-1', 'nt-1', 'svc-nt-1', 'Saç kesimi', $1, 'Ayşe Yılmaz', '05320000001', $2, $3)", [staffIds[0], starts, ends]);
    await tx.query("INSERT INTO reminder_messages (id, tenant_id, appointment_id, to_phone, body) VALUES ('nrm-1', 'nt-1', 'nap-1', '05320000001', 'Merhaba')");
    await tx.query("INSERT INTO reviews (id, tenant_id, customer_name, rating, body) VALUES ('nrv-1', 'nt-1', 'A', 5, '')");
  });
  type N = { items: Array<{ key: string; count: number }>; total: number };
  const get = (r: N, k: string) => r.items.find((i) => i.key === k)?.count;
  const owner = (await getNotifications(db, "nt-1", { all: true }, true)) as N;
  assert.equal(get(owner, "new"), 1);
  assert.equal(get(owner, "today"), 1);
  assert.equal(get(owner, "reminders"), 1);
  assert.equal(get(owner, "reviews"), 1);
  assert.equal(owner.total, 4);
  const staff = (await getNotifications(db, "nt-1", { all: false, staffId: staffIds[0] }, false)) as N;
  assert.equal(get(staff, "today"), 1);
  assert.equal(staff.items.some((i) => i.key === "reviews"), false, "personel yorum bildirimi görmemeli");
  const other = (await getNotifications(db, "nt-1", { all: false, staffId: null }, false)) as N;
  assert.equal(get(other, "today"), 0, "personel kaydı olmayan üye hiçbir randevu görmemeli");
});

test("business profile: logo and cover fit (zoom and focus) are validated and reset when a new image is uploaded", async () => {
  const bp = await import("../src/lib/business-profile");
  await seedBookable("fit-1", 0, true);
  const img = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  await bp.saveBusinessProfile(db, "fit-1", { logo: img, cover: img }, "x");
  let p = await bp.getBusinessProfile(db, "fit-1");
  assert.equal(p!.logoFit, null, "varsayılan kırpma yok");
  await bp.saveBusinessProfile(db, "fit-1", { logoFit: { zoom: 1.5, x: 20, y: 80 }, coverFit: { zoom: 2, x: 50, y: 10 } }, "x");
  p = await bp.getBusinessProfile(db, "fit-1");
  assert.deepEqual(p!.logoFit, { zoom: 1.5, x: 20, y: 80 });
  assert.deepEqual(p!.coverFit, { zoom: 2, x: 50, y: 10 });
  const pub = await bp.getPublicBusinessPage(db, "fit-1");
  assert.equal(pub, null, "yayında olmayan işletme sayfası dönmez");
  await expectAppError(bp.saveBusinessProfile(db, "fit-1", { logoFit: { zoom: 5, x: 10, y: 10 } }), 422, "validation");
  await expectAppError(bp.saveBusinessProfile(db, "fit-1", { coverFit: { zoom: 1, x: -1, y: 10 } }), 422, "validation");
  await bp.saveBusinessProfile(db, "fit-1", { logo: img }, "x");
  assert.equal((await bp.getBusinessProfile(db, "fit-1"))!.logoFit, null, "yeni logo kırpmayı sıfırlar");
  assert.deepEqual((await bp.getBusinessProfile(db, "fit-1"))!.coverFit, { zoom: 2, x: 50, y: 10 }, "kapak kırpması korunur");
});

test("sector modules: photo delivery is only for photographers; other sectors cannot enable it", async () => {
  const { saveModules, getModules } = await import("../src/lib/modules");
  await seedBookable("sm-f", 0, true);
  await setSector("sm-f", "fotografci");
  await seedBookable("sm-k", 0, true);
  await setSector("sm-k", "sac-makyaj");
  assert.equal((await getModules(db, "sm-f")).photo_delivery, true);
  await expectAppError(saveModules(db, "sm-k", { photo_delivery: true }, "x"), 422, "validation");
  await saveModules(db, "sm-f", { stats: false }, "x");
  assert.equal((await getModules(db, "sm-f")).stats, false, "kapatılan modül kaydedilir");
});

test("photo delivery: limit, expiry, token scope and single submission", async () => {
  const dl = await import("../src/lib/delivery");
  const { saveModules } = await import("../src/lib/modules");
  await seedBookable("dl-1", 0, true);
  await setSector("dl-1", "fotografci");
  await seedBookable("dl-2", 0, true);
  await setSector("dl-2", "fotografci");
  const img = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  const { id, token } = await dl.createDeliverySession(db, "dl-1", { title: "Düğün çekimi", clientName: "Ayşe", photoLimit: 2 }, "x");
  const a = await dl.addDeliveryPhoto(db, "dl-1", id, { image: img }, "x");
  const b = await dl.addDeliveryPhoto(db, "dl-1", id, { image: img }, "x");
  await dl.addDeliveryPhoto(db, "dl-1", id, { image: img }, "x");
  const pub = await dl.getPublicDelivery(db, "dl-1", token);
  assert.equal(pub.photos.length, 3);
  assert.equal(pub.submitted, false);
  await expectAppError(dl.getPublicDelivery(db, "dl-1", "yanlis-token"), 404, "not_found");
  await expectAppError(dl.getPublicDelivery(db, "dl-2", token), 404, "not_found");
  await expectAppError(dl.submitDeliverySelection(db, "dl-1", token, { photoIds: [] }), 422, "validation");
  await expectAppError(dl.submitDeliverySelection(db, "dl-1", token, { photoIds: [a, b, a] }), 422, "validation");
  const pickThree = (await dl.getPublicDelivery(db, "dl-1", token)).photos.map((x) => x.id);
  await expectAppError(dl.submitDeliverySelection(db, "dl-1", token, { photoIds: pickThree }), 422, "validation");
  await dl.submitDeliverySelection(db, "dl-1", token, { photoIds: [a, b], favorites: [b, "yok", b], notes: { [a]: "  rötuş: arka plan  ", yok: "x", [b]: "   " } });
  {
    const pub = await dl.getPublicDelivery(db, "dl-1", token);
    const pa = pub.photos.find((p) => p.id === a)!, pb = pub.photos.find((p) => p.id === b)!;
    assert.equal(pa.note, "rötuş: arka plan", "not kırpılarak kaydedilir");
    assert.equal(pa.favorite, false);
    assert.equal(pb.favorite, true, "favori seçim sınırından bağımsız");
    assert.equal(pb.note, "", "boş not kaydedilmez");
    const sum = (await dl.listDeliverySessions(db, "dl-1")).find((x) => x.token === token)!;
    assert.equal(sum.favoriteCount, 1);
    assert.equal(sum.noteCount, 1);
  }
  const after = await dl.getPublicDelivery(db, "dl-1", token);
  assert.equal(after.submitted, true);
  assert.equal(after.photos.filter((x) => x.selected).length, 2);
  await expectAppError(dl.submitDeliverySelection(db, "dl-1", token, { photoIds: [a] }), 409, "already_submitted");
  const sum = await dl.listDeliverySessions(db, "dl-1");
  assert.equal(sum[0].selectedCount, 2);
  await dl.updateDeliverySession(db, "dl-1", id, { closed: true }, "x");
  await expectAppError(dl.addDeliveryPhoto(db, "dl-1", id, { image: img }, "x"), 409, "closed");
  // Süre dolumu
  const s2 = await dl.createDeliverySession(db, "dl-1", { title: "Nişan", photoLimit: 5 }, "x");
  await dl.addDeliveryPhoto(db, "dl-1", s2.id, { image: img }, "x");
  await withTenant(db, "dl-1", (tx) => tx.query("UPDATE delivery_sessions SET expires_at = now() - interval '1 day' WHERE id = $1", [s2.id]));
  await expectAppError(dl.submitDeliverySelection(db, "dl-1", s2.token, { photoIds: [] }), 422, "validation");
  const pub2 = await dl.getPublicDelivery(db, "dl-1", s2.token);
  assert.equal(pub2.expired, true);
  // Modül kapalıysa uç nokta yok
  await saveModules(db, "dl-1", { photo_delivery: false }, "x");
  await expectAppError(dl.listDeliverySessions(db, "dl-1"), 404, "not_found");
});

test("venue: day and session bookings are unique, cancel frees the slot, deposit is validated, sector gate applies", async () => {
  const v = await import("../src/lib/venue");
  await seedBookable("vn-1", 0, true);
  await setSector("vn-1", "dugun-salonu");
  await seedBookable("vn-2", 0, true);
  await setSector("vn-2", "fotografci");
  const id1 = await v.createVenueSession(db, "vn-1", { date: "2026-12-05", slot: "gece", coupleName: "Ayşe & Mehmet", phone: "0532 111 22 33", priceTl: 90000, depositTl: 20000 }, "x");
  await expectAppError(v.createVenueSession(db, "vn-1", { date: "2026-12-05", slot: "gece", coupleName: "Başka Çift", priceTl: 1, depositTl: 0 }), 409, "slot_taken");
  await v.createVenueSession(db, "vn-1", { date: "2026-12-05", slot: "gunduz", coupleName: "Gündüz Çifti", priceTl: 50000, depositTl: 0 }, "x");
  await expectAppError(v.createVenueSession(db, "vn-1", { date: "2026-12-06", slot: "gece", coupleName: "Kapora Hatası", priceTl: 1000, depositTl: 5000 }), 422, "validation");
  await expectAppError(v.createVenueSession(db, "vn-1", { date: "2026-02-31", slot: "gece", coupleName: "Geçersiz Tarih" }), 422, "validation");
  let list = await v.listVenueSessions(db, "vn-1", "2026-12-01", "2026-12-31");
  assert.equal(list.length, 2);
  assert.equal(list.find((x) => x.slot === "gece")!.phone, "05321112233".replace(/^0/, "0"), "telefon rakamlara indirgenir");
  await v.updateVenueSession(db, "vn-1", id1, { status: "iptal" }, "x");
  await v.createVenueSession(db, "vn-1", { date: "2026-12-05", slot: "gece", coupleName: "Yeni Çift", priceTl: 1, depositTl: 0 }, "x");
  await expectAppError(v.updateVenueSession(db, "vn-1", id1, { status: "aktif" }, "x"), 409, "slot_taken");
  await expectAppError(v.listVenueSessions(db, "vn-2", "2026-12-01", "2026-12-31"), 404, "not_found");
  await expectAppError(v.listVenueSessions(db, "vn-1", "bozuk", "2026-12-31"), 422, "validation");
});

test("venue: session couple appears in customers with event date and hall, deposit linked; existing profile kept", async () => {
  const v = await import("../src/lib/venue");
  const cu = await import("../src/lib/customers");
  await seedBookable("vc-1", 0, true);
  await setSector("vc-1", "dugun-salonu");
  await cu.createCustomer(db, "vc-1", { name: "Elle Girilen", phone: "05330000001" }, "x");
  await v.createVenueSession(db, "vc-1", { date: "2027-06-12", slot: "gece", coupleName: "Zeynep & Can", phone: "0532 444 55 66", priceTl: 120000, depositTl: 30000 }, "x");
  await v.createVenueSession(db, "vc-1", { date: "2027-06-13", slot: "gece", coupleName: "Başka İsim", phone: "05330000001", priceTl: 1, depositTl: 0 }, "x");
  await v.createVenueSession(db, "vc-1", { date: "2027-06-14", slot: "gece", coupleName: "Telefonsuz Çift", priceTl: 1, depositTl: 0 }, "x");
  const list = await cu.listCustomers(db, "vc-1");
  const c = list.find((x) => x.phone === "905324445566");
  assert.ok(c, "seans çifti müşteri listesinde");
  assert.equal(list.length, 2, "telefonsuz seans müşteri açmaz");
  const d = await cu.getCustomerDetail(db, "vc-1", "905324445566");
  assert.equal(d!.name, "Zeynep & Can");
  assert.equal(d!.eventDate, "2027-06-12");
  assert.ok(d!.venue.length > 0, "salon adı yazılır");
  assert.equal((await cu.getCustomerDetail(db, "vc-1", "905330000001"))!.name, "Elle Girilen", "var olan ad korunur");
  const led = await withTenant(db, "vc-1", (tx) => tx.query<{ p: string }>("SELECT customer_phone AS p FROM ledger_entries WHERE venue_session_id IS NOT NULL"));
  assert.equal(led.rows[0].p, "905324445566", "kapora müşteriye bağlı");
});

test("venue reservation: package + menu (ikame/ekleme) pricing, offers do not lock, stages lock, payments and customer balance", async () => {
  const vb = await import("../src/lib/venue-booking");
  const vq = await import("../src/lib/venue-quote");
  const ca = await import("../src/lib/customer-account");
  await seedBookable("vr-1", 0, true);
  await setSector("vr-1", "dugun-salonu");
  const kofte = await vb.saveMenuItem(db, "vr-1", null, { category: "Ana yemek", name: "Izgara Köfte" }, "x");
  const sinitzel = await vb.saveMenuItem(db, "vr-1", null, { category: "Ana yemek", name: "Tavuk Şinitzel" }, "x");
  const kokteyl = await vb.saveMenuItem(db, "vr-1", null, { category: "Kokteyl", name: "Kokteyl tabağı", extraPpTl: 50 }, "x");
  const pkg = await vb.savePackage(db, "vr-1", null, { name: "Altın paket", hallFeeTl: 20000, ppPriceTl: 500, itemIds: [kofte] }, "x");
  await vb.saveVenueSettings(db, "vr-1", { pesinPct: 10, depositPct: 30 }, "x");
  const body = {
    date: "2027-07-10", slot: "gece", coupleName: "Ayşe & Mehmet", phone: "0532 777 88 99", guestCount: 200, eventType: "dugun", seating: "yuvarlak",
    packageId: pkg, items: [{ itemId: sinitzel, mode: "ikame", replacesItemId: kofte }, { itemId: kokteyl, mode: "ekleme" }],
    extras: [{ name: "Havai fişek", amountTl: 5000 }], discountTl: 5000, paymentOption: "pesin",
  };
  // Teklif tarihi kilitlemez: aynı seansa iki teklif.
  const t1 = await vb.saveReservation(db, "vr-1", null, { ...body, stage: "teklif" }, "x");
  const t2 = await vb.saveReservation(db, "vr-1", null, { ...body, coupleName: "Diğer Çift", phone: "05327778800", stage: "teklif" }, "x");
  const r1 = await vb.getReservation(db, "vr-1", t1);
  assert.equal(r1.quote.listTl, 135000, "20.000 + 500×200 + 50×200 + 5.000");
  assert.equal(r1.priceTl, 117000, "(135.000 − 5.000) × %90");
  assert.ok(/^\d{4}-\d{3}$/.test(r1.contractNo ?? ""), "sözleşme no");
  assert.equal(r1.items.find((i) => i.mode === "ikame")!.replacesName, "Izgara Köfte");
  await expectAppError(vb.saveReservation(db, "vr-1", null, { ...body, stage: "teklif", depositTl: 1000 }), 422, "validation");
  await expectAppError(vb.saveReservation(db, "vr-1", null, { ...body, stage: "teklif", items: [{ itemId: kokteyl, mode: "ikame", replacesItemId: sinitzel }] }), 422, "validation");
  // Ön rezervasyon kilitler; ikinci teklif aynı seansa geçemez.
  await vb.setReservationStage(db, "vr-1", t1, { stage: "on_rezervasyon" }, "x");
  await expectAppError(vb.setReservationStage(db, "vr-1", t2, { stage: "kesin" }), 409, "slot_taken");
  // Kaporalıya geçiş ve kapora: toplam 130.000, kapora 39.000 kasaya.
  await vb.saveReservation(db, "vr-1", t1, { ...body, stage: "kesin", paymentOption: "kaporali", depositTl: 39000 }, "x");
  let r = await vb.getReservation(db, "vr-1", t1);
  assert.equal(r.priceTl, 130000);
  assert.equal(r.quote.depositTl, 39000);
  assert.equal(r.paidTl, 39000);
  await expectAppError(vb.addReservationPayment(db, "vr-1", t1, { amountTl: 100000, method: "nakit" }), 422, "validation");
  await vb.addReservationPayment(db, "vr-1", t1, { amountTl: 20000, method: "havale" }, "x");
  await expectAppError(vb.setReservationStage(db, "vr-1", t1, { stage: "teklif" }), 409, "has_payments");
  // Müşteri bakiyesi ve müşteri ekranından tahsilat.
  const acc = await ca.getCustomerAccount(db, "vr-1", "905327778899");
  const open = acc!.open.find((o) => o.kind === "salon")!;
  assert.equal(open.balanceTl, 71000);
  await ca.collectPayment(db, "vr-1", "905327778899", { amountTl: 1000, method: "nakit" }, "x");
  r = await vb.getReservation(db, "vr-1", t1);
  assert.equal(r.balanceTl, 70000);
  assert.equal(r.payments.length, 3);
  // Teklif bakiyeye girmez.
  assert.equal((await ca.getCustomerAccount(db, "vr-1", "905327778800"))!.balanceTl, 0);
  // Ödeme planı: kapora + eşit taksitler, toplam korunur.
  const plan = vq.buildPaymentPlan(130000, 39000, 3, "2026-12-03", "2027-07-10");
  assert.equal(plan.length, 4);
  assert.equal(Math.round(plan.reduce((a, x) => a + x.amountTl, 0)), 130000);
  assert.ok(plan[3].dueDate <= "2027-07-03");
});

test("period comparison: current vs previous vs last year; venue occupancy and conversion", async () => {
  const pc = await import("../src/lib/period-compare");
  const rp = await import("../src/lib/reports");
  const vb = await import("../src/lib/venue-booking");
  assert.equal(pc.shiftYear("2028-02-29", -1), "2027-02-28");
  assert.equal(pc.change(150, 100), 50);
  assert.equal(pc.change(5, 0), null);
  assert.equal(pc.shiftMonth("2027-03-01", -1), "2027-02-01");
  assert.equal(pc.shiftMonth("2027-01-01", -1), "2026-12-01");
  await seedBookable("cmp-1", 0, true);
  await setSector("cmp-1", "dugun-salonu");
  await withTenant(db, "cmp-1", async (tx) => {
    for (const [d, amt] of [["2027-03-10", 1000], ["2027-02-10", 400], ["2026-03-10", 500]] as Array<[string, number]>) {
      await tx.query("INSERT INTO ledger_entries (id, tenant_id, kind, category, description, amount_tl, method, occurred_at, receipt_no) VALUES ($1, 'cmp-1', 'gelir', 'Diğer', 'x', $2, 'nakit', $3, $1)", [`cmp-${d}`, amt, `${d}T12:00:00+03:00`]);
    }
  });
  await vb.saveReservation(db, "cmp-1", null, { date: "2027-03-20", slot: "gece", stage: "kesin", coupleName: "A & B", hallFeeTl: 50000 }, "x");
  await vb.saveReservation(db, "cmp-1", null, { date: "2027-03-21", slot: "gece", stage: "teklif", coupleName: "C & D", hallFeeTl: 40000 }, "x");
  const p = rp.parsePeriod("ozel", "2027-03-01", "2027-03-31");
  const c = await pc.getComparison(db, "cmp-1", p, true);
  assert.equal(c.metrics[0].income, 1000);
  assert.equal(c.metrics[1].income, 400, "önceki 31 gün");
  assert.equal(c.metrics[2].income, 500, "geçen yıl mart");
  assert.equal(c.metrics[0].venue!.sold, 1);
  assert.equal(c.metrics[0].venue!.capacity, 62, "31 gün × 2 seans × 1 salon");
  assert.equal(c.metrics[0].venue!.contractTl, 50000);
  assert.equal(c.months[2].thisYear, 1000);
  assert.equal(c.months[2].lastYear, 500);
});

// Geçerli, küçük bir PNG (imza görseli) üretir.
function testPng(seed: number): string {
  const zlib = require("node:zlib") as typeof import("node:zlib");
  const w = 120, h = 40;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 4 + 1) + 1 + x * 4; const v = (x * 7 + y * 13 + seed * 31) % 256; raw[o] = v; raw[o + 1] = 255 - v; raw[o + 2] = (v * 3) % 256; raw[o + 3] = 255; } }
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 0 })), chunk("IEND", Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

test("venue contracts: snapshot from reservation, tenant isolation, digital signing with content hash, signed PDF, revision, wet scan, template versions", async () => {
  const vb = await import("../src/lib/venue-booking");
  const vc = await import("../src/lib/venue-contracts");
  await seedBookable("vk-1", 0, true); await setSector("vk-1", "dugun-salonu");
  await seedBookable("vk-2", 0, true); await setSector("vk-2", "dugun-salonu");
  await withTenant(db, "vk-1", (tx) => tx.query("INSERT INTO customer_profiles (tenant_id, customer_phone, name, tc_no, address) VALUES ('vk-1', '905321230000', 'Şule & Ömer Çağlar', '12345678901', 'Gül Sok. 3, İzmir') ON CONFLICT DO NOTHING"));
  const rid = await vb.saveReservation(db, "vk-1", null, { date: "2027-08-21", slot: "gece", stage: "kesin", coupleName: "Şule & Ömer Çağlar", phone: "05321230000", guestCount: 250, hallFeeTl: 100000, depositTl: 30000 }, "x");
  const offer = await vb.saveReservation(db, "vk-1", null, { date: "2027-08-22", slot: "gece", stage: "teklif", coupleName: "Teklif Çifti", phone: "05321230001", hallFeeTl: 1 }, "x");

  const tpls = await vc.listContractTemplates(db, "vk-1");
  assert.equal((await vc.listContractTemplates(db, "vk-1")).length, 15, "ikinci açılışta tekrar eklenmez");
  assert.equal(tpls.length, 15, "örnek şablon kütüphanesi ilk kullanımda eklenir");
  assert.equal(tpls[0].title, "Düğün Sözleşmesi");
  assert.ok(tpls[0].isDefault);
  assert.equal(tpls[0].version, 1);
  const id = await vc.createVenueContract(db, "vk-1", { reservationId: rid, signMethod: "dijital" }, "x");
  await expectAppError(vc.createVenueContract(db, "vk-1", { reservationId: rid }), 409, "contract_exists");
  let d = await vc.getVenueContract(db, "vk-1", id);
  const res = await vb.getReservation(db, "vk-1", rid);
  assert.equal(d.no, res.contractNo, "sözleşme no rezervasyonla aynı");
  assert.equal(d.snapshot.customer.tc, "123******01", "T.C. panelde maskeli");
  assert.equal(d.snapshot.finance.totalTl, 100000);
  assert.equal(d.snapshot.finance.paidTl, 30000);
  assert.equal(d.status, "taslak");
  assert.ok(d.doc.blocks.some((b) => b.type === "clause" && b.text.includes("Şule & Ömer Çağlar")), "değişkenler dolduruldu");
  // İzolasyon: başka işletme göremez; bağlantı da başka işletme adıyla açılmaz.
  await expectAppError(vc.getVenueContract(db, "vk-2", id), 404, "not_found");
  await expectAppError(vc.sendVenueContract(db, "vk-2", id), 404, "not_found");

  // Şablon: taslak kaydı sürümü değiştirmez; yayın yeni sürüm açar, mevcut sözleşme eski sürümde kalır.
  const tl = { ...tpls[0].layout, title: "Yeni Başlık" };
  assert.equal((await vc.saveContractTemplate(db, "vk-1", tpls[0].id, { layout: tl, eventType: "dugun" }, "x")).version, 1);
  assert.equal((await vc.saveContractTemplate(db, "vk-1", tpls[0].id, { layout: tl, eventType: "dugun", publish: true }, "x")).version, 2);
  d = await vc.getVenueContract(db, "vk-1", id);
  assert.equal(d.templateVersion, 1);
  assert.equal(d.doc.title, "Düğün Sözleşmesi");

  // Dijital imza
  const sent = await vc.sendVenueContract(db, "vk-1", id, "x");
  assert.ok(sent.token && sent.token.length >= 40);
  await expectAppError(vc.refreshVenueContract(db, "vk-1", id, {}, "x"), 409, "locked");
  assert.equal(await vc.getForSigning(db, "vk-1", "yanlis-token-yanlis-token-yanlis-token-yanlis"), null);
  assert.equal(await vc.getForSigning(db, "vk-2", sent.token!), null);
  const view = await vc.getForSigning(db, "vk-1", sent.token!);
  assert.ok(view && view.contentHash.length === 64);
  await expectAppError(vc.signAsCustomer(db, "vk-1", sent.token!, { name: "Şule Çağlar", image: testPng(1), consent: true, contentHash: "0".repeat(64) }, "1.2.3.4", "ua"), 409, "content_changed");
  await expectAppError(vc.signAsCustomer(db, "vk-1", sent.token!, { name: "Şule Çağlar", image: testPng(1), consent: false, contentHash: view!.contentHash }, "1.2.3.4", "ua"), 422, "validation");
  await vc.signAsCustomer(db, "vk-1", sent.token!, { name: "Şule Çağlar", image: testPng(1), consent: true, contentHash: view!.contentHash }, "1.2.3.4", "ua");
  assert.equal((await vc.getVenueContract(db, "vk-1", id)).status, "kismen_imzalandi");
  await expectAppError(vc.signAsCustomer(db, "vk-1", sent.token!, { name: "Şule Çağlar", image: testPng(1), consent: true, contentHash: view!.contentHash }, "1.2.3.4", "ua"), 409, "already_signed");
  await vc.signAsBusiness(db, "vk-1", id, { name: "Salon Yetkilisi", image: testPng(2) }, "owner-1", "5.6.7.8", "ua");
  d = await vc.getVenueContract(db, "vk-1", id);
  assert.equal(d.status, "imzalandi");
  assert.equal(d.signatures.length, 2);
  assert.ok(d.signatures.every((s) => s.contentHash === d.contentHash), "imzalar içerik özetine bağlı");
  const pdfDoc = d.documents.find((x) => x.kind === "imzali_pdf");
  assert.ok(pdfDoc && pdfDoc.sha256.length === 64, "imzalı PDF saklandı");
  const pdf = await vc.contractPdfFor(db, "vk-1", id);
  assert.equal(Buffer.from(pdf.bytes.subarray(0, 4)).toString("latin1"), "%PDF");
  assert.equal(await vc.getForSigning(db, "vk-1", sent.token!), null, "imzadan sonra bağlantı kapanır");
  await expectAppError(vc.sendVenueContract(db, "vk-1", id), 409, "locked");

  // Revizyon: imzalı sözleşme kalır, yeni taslak açılır.
  const nid = await vc.reviseVenueContract(db, "vk-1", id, "x");
  const nd = await vc.getVenueContract(db, "vk-1", nid);
  assert.equal(nd.status, "taslak");
  assert.equal(nd.revisionNo, 2);
  assert.equal(nd.no, `${d.no}/R2`);
  assert.equal(nd.templateVersion, 2, "revizyon şablonun son sürümünü alır");
  const old = await vc.getVenueContract(db, "vk-1", id);
  assert.equal(old.status, "imzalandi");
  assert.equal(old.supersededBy, nid);
  await expectAppError(vc.reviseVenueContract(db, "vk-1", id), 409, "superseded");

  // Islak imza: taranmış belge yüklenince imzalandı.
  await vc.refreshVenueContract(db, "vk-1", nid, { signMethod: "islak" }, "x");
  await vc.sendVenueContract(db, "vk-1", nid, "x");
  const fake = `data:application/pdf;base64,${Buffer.from("%PDF-1.4\n" + "x".repeat(200)).toString("base64")}`;
  await expectAppError(vc.uploadWetScan(db, "vk-1", nid, { dataUrl: `data:image/png;base64,${Buffer.from("x".repeat(200)).toString("base64")}` }), 422, "validation");
  await vc.uploadWetScan(db, "vk-1", nid, { dataUrl: fake, fileName: "imzali tarama.pdf" }, "x");
  const wd = await vc.getVenueContract(db, "vk-1", nid);
  assert.equal(wd.status, "imzalandi");
  assert.equal(wd.documents[0].kind, "islak_tarama");
  await vc.completeVenueContract(db, "vk-1", nid, "x");
  assert.equal((await vc.getVenueContract(db, "vk-1", nid)).status, "tamamlandi");
  assert.ok(wd.events.length >= 3, "işlem geçmişi");
  // Liste filtreleri
  assert.equal((await vc.listVenueContracts(db, "vk-1", { q: "Şule", docType: "sozlesme" })).length, 2);
  assert.equal((await vc.listVenueContracts(db, "vk-1", { status: "tamamlandi" })).length, 1);
  assert.equal((await vc.listVenueContracts(db, "vk-2", {})).length, 0);
  // Örnek şablonlar ve belge türleri: teklif aşamasında yalnızca teklif belgesi; protokol birden çok; numaralar türe göre.
  // Elle ekleme ad üzerinden eksikleri tamamlar: testte yeniden adlandırılan Düğün şablonu yeniden eklenir, gerisi zaten var.
  assert.equal(await vc.addSampleTemplates(db, "vk-1", "x"), 1);
  assert.equal(await vc.addSampleTemplates(db, "vk-1", "x"), 0);
  const all = await vc.listContractTemplates(db, "vk-1");
  const offerTpl = all.find((t) => t.docType === "teklif")!;
  const protoTpl = all.find((t) => t.title.startsWith("Ek Protokol"))!;
  await expectAppError(vc.createVenueContract(db, "vk-1", { reservationId: offer, templateId: all.find((t) => t.docType === "sozlesme")!.id }), 409, "reservation_is_offer");
  const tid = await vc.createVenueContract(db, "vk-1", { reservationId: offer }, "x");
  const td = await vc.getVenueContract(db, "vk-1", tid);
  assert.equal(td.docType, "teklif");
  assert.equal(td.templateTitle, offerTpl.title);
  assert.ok(/-T1$/.test(td.no), "teklif numarası");
  assert.ok(td.doc.blocks.some((b) => b.type === "table" && b.rows.some(([k]) => k.startsWith("Peşin"))), "fiyat ve ödeme seçenekleri");
  const p1 = await vc.createVenueContract(db, "vk-1", { reservationId: rid, templateId: protoTpl.id }, "x");
  const p2 = await vc.createVenueContract(db, "vk-1", { reservationId: rid, templateId: protoTpl.id }, "x");
  assert.ok((await vc.getVenueContract(db, "vk-1", p1)).no.endsWith("-P1"));
  assert.ok((await vc.getVenueContract(db, "vk-1", p2)).no.endsWith("-P2"));
  assert.equal((await vc.listVenueContracts(db, "vk-1", { docType: "protokol" })).length, 2);
  // Eski basit sözleşme ekranı salon sözleşmesini değiştiremez.
  const ct = await import("../src/lib/contracts");
  await expectAppError(ct.updateContract(db, "vk-1", id, { title: "Değişti", body: "x", status: "taslak" }), 409, "managed_contract");
  // Türkçe karakterli PDF üretimi
  const lay = await import("../src/lib/contract-layout");
  const pdfMod = await import("../src/lib/contract-pdf");
  const bytes = await pdfMod.contractPdf(lay.renderDoc(lay.defaultLayout("Kına Gecesi Sözleşmesi"), lay.sampleSnapshot({ name: "Çağrı Düğün Salonu", address: "İğdır", phone: "0", logo: null })));
  assert.ok(bytes.length > 5000);
});

test("signup: owner name required; province and district must come from the Turkey list and match", async () => {
  const loc = await import("../src/lib/tr-locations");
  assert.equal(loc.PROVINCES.length, 81);
  assert.equal(Object.values(loc.TR_LOCATIONS).reduce((a, d) => a + d.length, 0), 973);
  assert.ok(loc.isValidLocation("İzmir", "Karşıyaka"));
  assert.ok(!loc.isValidLocation("İzmir", "Kadıköy"));
  const base = { password: "Guclu-Parola-1", tenantName: "Konum Salonu", sector: "fotografci" };
  await expectAppError(signup(db, { ...base, email: "konum1@test.com", city: "Izmir", district: "Karşıyaka", ownerName: "Ali Veli" }, "ip-loc-1"), 422, "validation");
  await expectAppError(signup(db, { ...base, email: "konum2@test.com", city: "İzmir", district: "Kadıköy", ownerName: "Ali Veli" }, "ip-loc-2"), 422, "validation");
  await expectAppError(signup(db, { ...base, email: "konum3@test.com", city: "İzmir", district: "Karşıyaka", ownerName: "" }, "ip-loc-3"), 422, "validation");
  const ok = await signup(db, { ...base, email: "konum4@test.com", city: "İzmir", district: "Karşıyaka", ownerName: "  Ali   Veli " }, "ip-loc-4");
  const r = await db.transaction((tx) => tx.query<{ city: string; district: string; owner_name: string }>("SELECT city, district, owner_name FROM tenants WHERE id = $1", [ok.tenantId]));
  assert.deepEqual(r.rows[0], { city: "İzmir", district: "Karşıyaka", owner_name: "Ali Veli" });
  // İşletme profilinden değiştirme: il ve ilçe birlikte ve listeden; yetkili adı en az 3 karakter.
  const bp = await import("../src/lib/business-profile");
  await expectAppError(bp.saveBusinessProfile(db, ok.tenantId, { city: "Bursa", district: "Karşıyaka" }), 422, "validation");
  await expectAppError(bp.saveBusinessProfile(db, ok.tenantId, { ownerName: "A" }), 422, "validation");
  await bp.saveBusinessProfile(db, ok.tenantId, { city: "Bursa", district: "Nilüfer", ownerName: "Veli Ali" }, "x");
  const prof = await bp.getBusinessProfile(db, ok.tenantId);
  assert.equal(prof!.city, "Bursa");
  assert.equal(prof!.district, "Nilüfer");
  assert.equal(prof!.ownerName, "Veli Ali");
  await bp.saveBusinessProfile(db, ok.tenantId, { phone: "0224 000 00 00" }, "x");
  assert.equal((await bp.getBusinessProfile(db, ok.tenantId))!.district, "Nilüfer", "başka alan kaydı konumu değiştirmez");
});

test("nearby: nearest province from coordinates; firms sorted by distance, same province first, unknown cities skipped", async () => {
  const geo = await import("../src/lib/tr-coords");
  assert.equal(Object.keys(geo.PROVINCE_COORDS).length, 81);
  assert.equal(geo.nearestProvince(40.21, 28.98), "Bursa");
  assert.equal(geo.nearestProvince(41.04, 29.0), "İstanbul");
  assert.equal(geo.matchProvince(" bursa "), "Bursa");
  const d = geo.distanceKm(geo.PROVINCE_COORDS["Bursa"], geo.PROVINCE_COORDS["İstanbul"]);
  assert.ok(d > 80 && d < 105, `Bursa–İstanbul ≈ 92 km (${d})`);
  const hd = await import("../src/lib/home-data");
  const rows = [["nb-1", "Bursa Salon", "Bursa"], ["nb-2", "İstanbul Salon", "istanbul"], ["nb-3", "Van Salon", "Van"], ["nb-4", "Bilinmeyen", "Bilinmez Şehir"]];
  for (const [id, name, city] of rows) {
    await seedBookable(id, 0, true); await setSector(id, "dugun-salonu");
    await db.transaction((tx) => tx.query(
      "INSERT INTO booking_listings (tenant_id, sector, name, city, published) VALUES ($1, 'dugun-salonu', $2, $3, true) ON CONFLICT (tenant_id) DO UPDATE SET name = EXCLUDED.name, city = EXCLUDED.city, published = true",
      [id, name, city]));
  }
  const list = (await hd.listNearby(db, "Bursa", ["dugun-salonu"])).filter((c) => c.tenantId.startsWith("nb-"));
  assert.deepEqual(list.map((c) => c.tenantId), ["nb-1", "nb-2", "nb-3"]);
  assert.equal(list[0].km, 0);
  assert.ok(list[1].km < list[2].km);
  assert.equal((await hd.listNearby(db, "Yok", ["dugun-salonu"])).length, 0);
  assert.equal((await hd.listNearby(db, "Bursa", ["fotografci"])).filter((c) => c.tenantId.startsWith("nb-")).length, 0, "pasif kategoriler gösterilmez");
});

test("venue inquiries: only published venues accept requests; validation and status updates", async () => {
  const v = await import("../src/lib/venue");
  await seedBookable("vi-1", 0, false);
  await setSector("vi-1", "dugun-salonu");
  await expectAppError(v.createPublicInquiry(db, "vi-1", { name: "Ali Veli", phone: "05320000000" }), 404, "not_found");
  await withTenant(db, "vi-1", (tx) => tx.query("UPDATE tenant_profiles SET published = true"));
  await expectAppError(v.createPublicInquiry(db, "vi-1", { name: "A", phone: "05320000000" }), 422, "validation");
  await expectAppError(v.createPublicInquiry(db, "vi-1", { name: "Ali Veli", phone: "12" }), 422, "validation");
  await v.createPublicInquiry(db, "vi-1", { name: "Ali Veli", phone: "0532 000 00 00", eventDate: "2027-05-10", guestCount: 300, message: "Açık hava" });
  const items = await v.listVenueInquiries(db, "vi-1");
  assert.equal(items.length, 1);
  assert.equal(items[0].status, "yeni");
  assert.equal(items[0].eventDate, "2027-05-10");
  await v.setVenueInquiryStatus(db, "vi-1", items[0].id, "teklif_verildi", "x");
  assert.equal((await v.listVenueInquiries(db, "vi-1"))[0].status, "teklif_verildi");
});

test("venue deposit: recorded once in the ledger, follows changes, and amenities are stored as a clean list", async () => {
  const v = await import("../src/lib/venue");
  const { listLedger } = await import("../src/lib/ledger");
  const bp = await import("../src/lib/business-profile");
  await seedBookable("vd-1", 0, true);
  await setSector("vd-1", "dugun-salonu");
  const id = await v.createVenueSession(db, "vd-1", { date: "2027-03-14", slot: "gece", coupleName: "Kapora Testi", priceTl: 50000, depositTl: 10000 }, "x");
  const deposits = async () => (await withTenant(db, "vd-1", (tx) => tx.query<{ amount_tl: string; category: string }>("SELECT amount_tl::text, category FROM ledger_entries WHERE venue_session_id IS NOT NULL")) ).rows;
  let d = await deposits();
  assert.equal(d.length, 1);
  assert.equal(Number(d[0].amount_tl), 10000);
  assert.equal(d[0].category, "Kapora");
  await v.updateVenueSession(db, "vd-1", id, { depositTl: 15000, priceTl: 50000 }, "x");
  d = await deposits();
  assert.equal(d.length, 1, "kapora değişince tek kayıt güncellenir");
  assert.equal(Number(d[0].amount_tl), 15000);
  await v.updateVenueSession(db, "vd-1", id, { status: "iptal" }, "x");
  assert.equal((await deposits()).length, 1, "iptalde kapora kaydı silinmez");
  const ledger = await listLedger(db, "vd-1", { donem: "bugun" });
  assert.ok(ledger.entries.some((e) => e.category === "Kapora"), "kasa listesinde kapora görünür");
  await bp.saveBusinessProfile(db, "vd-1", { amenities: ["  Bahçe ", "Kapalı salon", "bahçe", ""] }, "x");
  assert.deepEqual((await bp.getBusinessProfile(db, "vd-1"))!.amenities, ["Bahçe", "Kapalı salon", "bahçe"]);
  await expectAppError(bp.saveBusinessProfile(db, "vd-1", { amenities: "bahçe" }), 422, "validation");
});

test("venue halls: same slot is allowed in different halls, conflicts stay within a hall; share links show availability without names; suppliers validated", async () => {
  const v = await import("../src/lib/venue");
  await seedBookable("vh-1", 0, true);
  await setSector("vh-1", "dugun-salonu");
  const ana = (await v.listVenueHalls(db, "vh-1"))[0];
  assert.equal(ana.name, "Ana salon", "ilk salon otomatik oluşur");
  const hallId = await v.saveVenueHall(db, "vh-1", null, { name: "Bahçe salonu", capacity: 300 }, "x");
  await v.createVenueSession(db, "vh-1", { date: "2027-06-01", slot: "gece", coupleName: "Ana Salon Çifti", priceTl: 1, depositTl: 0 }, "x");
  await v.createVenueSession(db, "vh-1", { date: "2027-06-01", slot: "gece", coupleName: "Bahçe Çifti", priceTl: 1, depositTl: 0, hallId }, "x");
  await expectAppError(v.createVenueSession(db, "vh-1", { date: "2027-06-01", slot: "gece", coupleName: "Çakışma", priceTl: 1, depositTl: 0, hallId }), 409, "slot_taken");
  await expectAppError(v.createVenueSession(db, "vh-1", { date: "2027-06-02", slot: "gunduz", coupleName: "Yanlış Salon", priceTl: 1, depositTl: 0, hallId: "olmayan" }), 422, "validation");
  const sessions = await v.listVenueSessions(db, "vh-1", "2027-06-01", "2027-06-30", hallId);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].coupleName, "Bahçe Çifti");
  const token = await v.createVenueShareLink(db, "vh-1", { label: "Çift A", days: 30 }, "x");
  const av = await v.getSharedAvailability(db, "vh-1", token, "2027-06-01", "2027-06-30");
  assert.equal(av.taken.length, 2);
  assert.equal(JSON.stringify(av).includes("Çifti"), false, "paylaşımda kişi adı olmamalı");
  assert.deepEqual(Object.keys(av.taken[0]).sort(), ["date", "hallId", "slot"], "paylaşılan kayıtta yalnızca salon, tarih ve seans olmalı");
  await expectAppError(v.getSharedAvailability(db, "vh-1", "yanlis", "2027-06-01", "2027-06-30"), 404, "not_found");
  const link = (await v.listVenueShareLinks(db, "vh-1"))[0];
  await v.revokeVenueShareLink(db, "vh-1", link.id, "x");
  await expectAppError(v.getSharedAvailability(db, "vh-1", token, "2027-06-01", "2027-06-30"), 404, "not_found");
  await v.saveVenueSupplier(db, "vh-1", null, { name: "Ses Sistemi Ltd", category: "muzik", phone: "0532 000 00 00", costTl: 12000 }, "x");
  await expectAppError(v.saveVenueSupplier(db, "vh-1", null, { name: "Hatalı", category: "uzay" }, "x"), 422, "validation");
  const sup = await v.listVenueSuppliers(db, "vh-1");
  assert.equal(sup.length, 1);
  assert.equal(sup[0].costTl, 12000);
});

test("venue services: guest count and menu replace duration; other sectors keep duration", async () => {
  const w = await import("../src/lib/workspace");
  await seedBookable("vs-1", 0, true);
  await setSector("vs-1", "dugun-salonu");
  await seedBookable("vs-2", 0, true);
  await setSector("vs-2", "sac-makyaj");
  await w.addService(db, "vs-1", { name: "Düğün paketi", priceTl: 90000, guestCount: 300, menu: "etli" }, "x");
  await expectAppError(w.addService(db, "vs-1", { name: "Eksik paket", priceTl: 1000, menu: "etli" }), 422, "validation");
  await expectAppError(w.addService(db, "vs-1", { name: "Yanlış menü", priceTl: 1000, guestCount: 100, menu: "uzay" }), 422, "validation");
  const venue = (await w.listServices(db, "vs-1")).find((x) => x.name === "Düğün paketi")!;
  assert.equal(venue.guestCount, 300);
  assert.equal(venue.menu, "etli");
  await w.addService(db, "vs-2", { name: "Saç kesimi", priceTl: 500, durationMin: 45 }, "x");
  const other = (await w.listServices(db, "vs-2")).find((x) => x.name === "Saç kesimi" && x.durationMin === 45)!;
  assert.equal(other.guestCount, null);
  assert.equal(other.menu, null);
});

test("organization: events validated, staff must belong to the tenant, tasks and budget totals, other sectors blocked", async () => {
  const o = await import("../src/lib/org");
  const { seedBookable: sb } = { seedBookable };
  const { staffIds } = await sb("og-1", 1, true);
  await setSector("og-1", "organizasyon");
  await sb("og-2", 0, true);
  await setSector("og-2", "sac-makyaj");
  const id = await o.saveOrgEvent(db, "og-1", null, { title: "Kurumsal gala", clientName: "Acme", clientPhone: "0532 111 22 33", eventDate: "2027-04-20", location: "Hilton", guestCount: 200, budgetTl: 150000, status: "onaylandi" }, "x");
  await expectAppError(o.saveOrgEvent(db, "og-1", null, { title: "X", eventDate: "2027-04-20" }), 422, "validation");
  await expectAppError(o.saveOrgEvent(db, "og-1", null, { title: "Tarih yok", eventDate: "2027-02-30" }), 422, "validation");
  await o.setOrgEventStaff(db, "og-1", id, [staffIds[0]], "x");
  await expectAppError(o.setOrgEventStaff(db, "og-1", id, ["baska-kisi"], "x"), 422, "validation");
  await o.addOrgTask(db, "og-1", id, { title: "Mekan onayı", dueDate: "2027-04-01", assigneeId: staffIds[0] }, "x");
  await o.addOrgTask(db, "og-1", id, { title: "Davetiye" }, "x");
  let d = await o.getOrgEvent(db, "og-1", id);
  assert.equal(d.tasks.length, 2);
  await o.setOrgTaskDone(db, "og-1", d.tasks[0].id, true, "x");
  let list = await o.listOrgEvents(db, "og-1");
  assert.equal(list[0].taskTotal, 2);
  assert.equal(list[0].taskDone, 1);
  assert.deepEqual(list[0].staffIds, [staffIds[0]]);
  await o.addOrgCost(db, "og-1", id, { name: "Ses ve ışık", category: "ekipman", amountTl: 40000 }, "x");
  await o.addOrgCost(db, "og-1", id, { name: "Yemek", category: "yemek", amountTl: 60000 }, "x");
  d = await o.getOrgEvent(db, "og-1", id);
  await o.setOrgCostPaid(db, "og-1", d.costs[0].id, true, "x");
  list = await o.listOrgEvents(db, "og-1");
  assert.equal(list[0].costTotal, 100000);
  assert.equal(list[0].costPaid, 40000);
  await expectAppError(o.addOrgCost(db, "og-1", id, { name: "Hatalı", amountTl: "" }), 422, "validation");
  await o.deleteOrgEvent(db, "og-1", id, "x");
  assert.equal((await o.listOrgEvents(db, "og-1")).length, 0);
  await expectAppError(o.listOrgEvents(db, "og-2"), 404, "not_found");
});

test("bridal files: created with status, validated, status changes persist, only hair and makeup sector", async () => {
  const b = await import("../src/lib/bridal");
  await seedBookable("br-1", 0, true);
  await setSector("br-1", "sac-makyaj");
  await seedBookable("br-2", 0, true);
  await setSector("br-2", "dugun-salonu");
  await b.saveBridalFile(db, "br-1", null, { brideName: "Elif Demir", phone: "0533 000 11 22", weddingDate: "2027-06-12", trialDate: "2027-05-02", package: "Gelin + nişan" }, "x");
  await expectAppError(b.saveBridalFile(db, "br-1", null, { brideName: "A" }), 422, "validation");
  await expectAppError(b.saveBridalFile(db, "br-1", null, { brideName: "Tarih", weddingDate: "2027-02-31" }), 422, "validation");
  let list = await b.listBridalFiles(db, "br-1");
  assert.equal(list.length, 1);
  assert.equal(list[0].status, "planlandi");
  assert.equal(list[0].phone, "05330001122");
  await b.saveBridalFile(db, "br-1", list[0].id, { status: "deneme_yapildi" }, "x");
  list = await b.listBridalFiles(db, "br-1");
  assert.equal(list[0].status, "deneme_yapildi");
  assert.equal(list[0].weddingDate, "2027-06-12", "kısmi güncelleme tarihi silmemeli");
  await expectAppError(b.listBridalFiles(db, "br-2"), 404, "not_found");
  await b.deleteBridalFile(db, "br-1", list[0].id, "x");
  assert.equal((await b.listBridalFiles(db, "br-1")).length, 0);
});

test("admin: only admins reach the console; disabled accounts cannot sign in; admins cannot demote or disable themselves", async () => {
  const adm = await import("../src/lib/admin");
  const { login: doLogin } = await import("../src/lib/auth");
  const adminId = await createUser(db, "root-admin@example.com", "yönetici-şifre-1");
  await db.transaction((tx) => tx.query("UPDATE users SET is_admin = true WHERE id = $1", [adminId]));
  const plainId = await createUser(db, "plain-user@example.com", "kullanici-şifre-1");
  const a = await doLogin(db, "root-admin@example.com", "yönetici-şifre-1");
  const u = await doLogin(db, "plain-user@example.com", "kullanici-şifre-1");
  assert.equal((await adm.requireAdmin(db, a.token)).id, adminId);
  await expectAppError(adm.requireAdmin(db, u.token), 403, "forbidden");
  await expectAppError(adm.requireAdmin(db, null), 401, "unauthenticated");
  await expectAppError(adm.setAdminUserFlags(db, adminId, adminId, { isAdmin: false }), 422, "validation");
  await adm.setAdminUserFlags(db, adminId, plainId, { disabled: true });
  assert.equal(await currentUser(db, u.token), null, "devre dışı kullanıcının oturumu kapanır");
  await expectAppError(doLogin(db, "plain-user@example.com", "kullanici-şifre-1"), 403, "account_disabled");
  await adm.setAdminUserFlags(db, adminId, plainId, { disabled: false });
  assert.ok((await adm.listAdminUsers(db)).some((x) => x.id === plainId));
});

test("admin packages and module flags: unknown modules rejected; a globally disabled module is off for every tenant", async () => {
  const adm = await import("../src/lib/admin");
  const { getModules } = await import("../src/lib/modules");
  await seedBookable("ad-1", 0, true);
  await setSector("ad-1", "fotografci");
  await expectAppError(adm.saveAdminPackage(db, "pro", { name: "Pro", priceTl: 100, modules: ["olmayan_modul"] }), 422, "validation");
  await adm.saveAdminPackage(db, "pro", { name: "Profesyonel", priceTl: 990, modules: ["stats", "ledger"], active: true });
  const pk = (await adm.listAdminPackages(db)).find((x) => x.id === "pro")!;
  assert.deepEqual(pk.modules, ["stats", "ledger"]);
  await setPlanAndRestore("ad-1", "pro", async () => {
    const m = await getModules(db, "ad-1");
    assert.equal(m.stats, true);
    assert.equal(m.photo_delivery, false, "paket kapsamı dışındaki modül kapalı");
  });
  await adm.saveAdminPackage(db, "pro", { name: "Profesyonel", priceTl: 990, modules: ["stats", "ledger", "photo_delivery"] });
  await adm.setAdminModule(db, "stats", { enabled: false });
  assert.equal((await getModules(db, "ad-1")).stats, false, "global kapatma tüm firmalarda geçerli");
  await adm.setAdminModule(db, "stats", { enabled: true });
  assert.equal((await getModules(db, "ad-1")).stats, true);
});

async function setPlanAndRestore(tenantId: string, plan: string, fn: () => Promise<void>) {
  await db.transaction((tx) => tx.query("UPDATE tenants SET plan = $2 WHERE id = $1", [tenantId, plan]));
  try { await fn(); } finally { await db.transaction((tx) => tx.query("UPDATE tenants SET plan = 'starter' WHERE id = $1", [tenantId])); }
}

test("site settings: valid content is stored, unsafe colors and links are rejected, a corrupt stored value falls back to defaults", async () => {
  const site = await import("../src/lib/site");
  const { DEFAULTS } = await import("../src/lib/site-defaults");
  const before = await site.getSiteSettings(db);
  assert.equal(before.home.heroTitle, DEFAULTS.home.heroTitle);
  const theme = { ...DEFAULTS.theme, light: { ...DEFAULTS.theme.light, primary: "#0a4d5c" }, buttonRadius: "square", defaultMode: "dark" };
  await site.saveSiteSetting(db, "theme", theme);
  const after = await site.getSiteSettings(db);
  assert.equal(after.theme.light.primary, "#0a4d5c");
  assert.equal(after.theme.defaultMode, "dark");
  await expectAppError(site.saveSiteSetting(db, "theme", { ...theme, light: { ...theme.light, primary: "red; background:url(x)" } }), 422, "validation");
  await expectAppError(site.saveSiteSetting(db, "theme", { ...theme, displayFont: "Comic Sans" }), 422, "validation");
  await expectAppError(site.saveSiteSetting(db, "footer", { text: "x", credit: "", links: [{ label: "Kötü", href: "javascript:alert(1)" }] }), 422, "validation");
  await expectAppError(site.saveSiteSetting(db, "nope", {}), 404, "not_found");
  await db.transaction((tx) => tx.query("UPDATE site_settings SET value = '{\"light\": 5}'::jsonb WHERE key = 'theme'"));
  assert.equal((await site.getSiteSettings(db)).theme.light.primary, DEFAULTS.theme.light.primary, "bozuk kayıt varsayılana döner");
});

// ---------- Panel özeti ----------
test("dashboard: greeting follows Istanbul time; staff see only their own appointments and no money", async () => {
  const { getDashboard, greeting, monthStart } = await import("../src/lib/dashboard");
  const { defaultModules } = await import("../src/lib/modules");
  const { addLedgerEntry } = await import("../src/lib/ledger");
  assert.equal(greeting(new Date("2030-01-15T05:30:00Z")), "Günaydın", "08:30 İstanbul");
  assert.equal(greeting(new Date("2030-01-15T11:00:00Z")), "Merhaba", "14:00 İstanbul");
  assert.equal(greeting(new Date("2030-01-15T17:00:00Z")), "İyi akşamlar", "20:00 İstanbul");
  assert.equal(greeting(new Date("2030-01-15T23:00:00Z")), "İyi akşamlar", "02:00 İstanbul");
  assert.equal(monthStart("2030-01-15", -1), "2029-12-01");
  const { serviceId, staffIds } = await seedBookable("db-1", 2, true);
  await createAppointment(db, "db-1", appt(serviceId, "10:00", { staffId: staffIds[0] }), { publicBooking: true });
  await createAppointment(db, "db-1", appt(serviceId, "12:00", { staffId: staffIds[1] }), { publicBooking: true });
  await addLedgerEntry(db, "db-1", { kind: "gelir", category: "Hizmet", amountTl: 900, occurredAt: APPT_DATE }, "x");
  await addLedgerEntry(db, "db-1", { kind: "gider", category: "Kira", amountTl: 300, occurredAt: APPT_DATE }, "x");
  const now = new Date(`${APPT_DATE}T06:00:00Z`);
  const base = { userId: "nobody", tenantName: "Salon", sector: "sac-makyaj", modules: defaultModules() };
  const owner = await getDashboard(db, "db-1", { ...base, isOwner: true, scope: { all: true } }, now);
  assert.equal(owner.greeting, "Günaydın");
  assert.equal(owner.name, "Salon");
  assert.equal(owner.todayCount, 2);
  assert.equal(owner.money!.monthIncome, 900);
  assert.equal(owner.money!.monthExpense, 300);
  assert.equal(owner.money!.months.length, 6);
  const staff = await getDashboard(db, "db-1", { ...base, isOwner: false, scope: { all: false, staffId: staffIds[0] } }, now);
  assert.equal(staff.todayCount, 1, "personel yalnızca kendi randevusunu görür");
  assert.equal(staff.money, null, "personel para bilgisini görmez");
  const none = await getDashboard(db, "db-1", { ...base, isOwner: false, scope: { all: false, staffId: null } }, now);
  assert.equal(none.todayCount, 0, "personel kaydı olmayan üye hiçbir randevu görmez");
});

// ---------- Randevu ekleri: ürün, ödeme, bakiye ----------
test("appointment extras: products and a payment are saved; completion records only the remaining balance", async () => {
  const { addProduct, listProducts } = await import("../src/lib/products");
  const { listAppointmentsRange, addAppointmentPayment, setAppointmentOutcome } = await import("../src/lib/appointments");
  const { listLedger } = await import("../src/lib/ledger");
  const { serviceId } = await seedBookable("ax-1", 1, true);
  await addProduct(db, "ax-1", { name: "Saç maskesi", priceTl: 150 }, "x");
  const [prod] = await listProducts(db, "ax-1");
  const a = await createAppointment(db, "ax-1", appt(serviceId, "10:00", { items: [{ productId: prod.id, qty: 2 }], payment: { amountTl: 200, method: "kart" }, note: "Uzun saç", customerEmail: "ayse@ornek.com", saveCustomer: true }), { actor: "x", publicBooking: false });
  const [row] = await listAppointmentsRange(db, "ax-1", APPT_DATE, "2030-05-15");
  assert.equal(row.id, a.id);
  assert.equal(row.serviceTl, 500);
  assert.equal(row.totalTl, 800, "500 hizmet + 2 × 150 ürün");
  assert.equal(row.paidTl, 200);
  assert.equal(row.balanceTl, 600);
  assert.equal(row.note, "Uzun saç");
  const profile = await withTenant(db, "ax-1", (tx) => tx.query<{ email: string }>("SELECT email FROM customer_profiles WHERE customer_phone = $1", [row.customerPhone]));
  assert.equal(profile.rows[0].email, "ayse@ornek.com", "yeni müşteri kartı oluşur");
  await expectAppError(addAppointmentPayment(db, "ax-1", a.id, { amountTl: 601, method: "nakit" }, "x"), 422, "validation");
  assert.equal((await addAppointmentPayment(db, "ax-1", a.id, { amountTl: 100, method: "nakit" }, "x")).balance, 500);
  await setAppointmentOutcome(db, "ax-1", a.id, "tamamlandi", "x");
  const v = await listLedger(db, "ax-1", { donem: "tumu" });
  assert.equal(v.summary.income, 800, "ödemeler + kalan bakiye = toplam; çift sayım yok");
  assert.equal(v.entries.filter((e) => e.category === "Randevu ödemesi").length, 2);
  await expectAppError(addAppointmentPayment(db, "ax-1", a.id, { amountTl: 10 }, "x"), 404, "not_found");
});

test("appointment extras: overpayment, unknown products and public bookings with extras are rejected or ignored", async () => {
  const { listAppointmentsRange } = await import("../src/lib/appointments");
  const { serviceId } = await seedBookable("ax-2", 1, true);
  await expectAppError(createAppointment(db, "ax-2", appt(serviceId, "10:00", { payment: { amountTl: 501 } }), { publicBooking: false }), 422, "validation");
  await expectAppError(createAppointment(db, "ax-2", appt(serviceId, "10:00", { items: [{ productId: "yok", qty: 1 }] }), { publicBooking: false }), 422, "validation");
  await expectAppError(createAppointment(db, "ax-2", appt(serviceId, "10:00", { payment: { amountTl: 50, method: "kripto" } }), { publicBooking: false }), 422, "validation");
  await createAppointment(db, "ax-2", appt(serviceId, "11:00", { payment: { amountTl: 300 }, note: "dışarıdan" }), { publicBooking: true });
  const rows = await listAppointmentsRange(db, "ax-2", APPT_DATE, "2030-05-15");
  assert.equal(rows.length, 1, "geçersiz istekler randevu bırakmaz");
  assert.equal(rows[0].paidTl, 0, "herkese açık randevu ödeme yazamaz");
  assert.equal(rows[0].note, "");
  await expectAppError(listAppointmentsRange(db, "ax-2", "2030-01-01", "2030-06-01"), 422, "validation");
});

test("appointment range: staff see only their own appointments; the range is tenant-isolated", async () => {
  const { listAppointmentsRange } = await import("../src/lib/appointments");
  const { serviceId, staffIds } = await seedBookable("ax-3", 2, true);
  await createAppointment(db, "ax-3", appt(serviceId, "10:00", { staffId: staffIds[0] }), { publicBooking: false });
  await createAppointment(db, "ax-3", appt(serviceId, "10:00", { staffId: staffIds[1] }), { publicBooking: false });
  assert.equal((await listAppointmentsRange(db, "ax-3", APPT_DATE, "2030-05-15")).length, 2);
  const mine = await listAppointmentsRange(db, "ax-3", APPT_DATE, "2030-05-15", { all: false, staffId: staffIds[0] });
  assert.equal(mine.length, 1);
  assert.equal(mine[0].staffName, "Personel 1");
  assert.equal((await listAppointmentsRange(db, "ax-2", "2030-05-14", "2030-05-15")).every((r) => r.id !== mine[0].id), true);
});

// ---------- Müşteri hesabı: satış, bakiye, tahsilat ----------
test("customer account: a partly paid sale and an appointment form the balance; collection pays oldest first", async () => {
  const { addProduct, listProducts } = await import("../src/lib/products");
  const { createSale, collectPayment, getCustomerAccount } = await import("../src/lib/customer-account");
  const { listLedger } = await import("../src/lib/ledger");
  const { serviceId } = await seedBookable("ca-1", 1, true);
  await addProduct(db, "ca-1", { name: "Şampuan", priceTl: 300 }, "x");
  const [prod] = await listProducts(db, "ca-1");
  await createAppointment(db, "ca-1", appt(serviceId, "10:00", { payment: { amountTl: 100 } }), { publicBooking: false });
  const sale = await createSale(db, "ca-1", PHONE, { items: [{ productId: prod.id, qty: 2 }, { serviceId, qty: 1 }], payment: { amountTl: 600, method: "kart" } }, "x");
  assert.equal(sale.totalTl, 1100, "2 × 300 ürün + 500 hizmet");
  assert.equal(sale.balanceTl, 500);
  let acc = (await getCustomerAccount(db, "ca-1", PHONE))!;
  assert.equal(acc.balanceTl, 900, "randevu 400 + satış 500");
  assert.equal(acc.open[0].kind, "randevu", "önce oluşturulan randevu");
  await expectAppError(collectPayment(db, "ca-1", PHONE, { amountTl: 901 }, "x"), 422, "validation");
  const r = await collectPayment(db, "ca-1", PHONE, { amountTl: 600, method: "nakit" }, "x");
  assert.equal(r.balanceTl, 300);
  assert.equal(r.applied, 2, "randevunun 400'ü kapanır, kalan 200 satışa gider");
  acc = (await getCustomerAccount(db, "ca-1", PHONE))!;
  assert.equal(acc.open.length, 1);
  assert.equal(acc.open[0].kind, "satis");
  assert.equal(acc.open[0].balanceTl, 300);
  assert.equal(acc.sales[0].items.length, 2);
  const v = await listLedger(db, "ca-1", { donem: "tumu" });
  assert.equal(v.summary.income, 1300, "100 ön ödeme + 600 satış + 600 tahsilat");
  await expectAppError(createSale(db, "ca-1", PHONE, { items: [] }, "x"), 422, "validation");
  await expectAppError(createSale(db, "ca-1", PHONE, { items: [{ productId: prod.id, qty: 1 }], payment: { amountTl: 301 } }, "x"), 422, "validation");
  await expectAppError(createSale(db, "ca-1", PHONE, { items: [{ productId: prod.id, serviceId, qty: 1 }] }, "x"), 422, "validation");
});

test("customer account: staff see and collect only for their own customers and sales", async () => {
  const { createSale, collectPayment, getCustomerAccount } = await import("../src/lib/customer-account");
  const { serviceId, staffIds } = await seedBookable("ca-2", 2, true);
  await createAppointment(db, "ca-2", appt(serviceId, "10:00", { staffId: staffIds[0] }), { publicBooking: false });
  const mine = { all: false as const, staffId: staffIds[0] };
  const other = { all: false as const, staffId: staffIds[1] };
  assert.equal(await getCustomerAccount(db, "ca-2", PHONE, other), null, "başka personelin müşterisi görünmez");
  await expectAppError(createSale(db, "ca-2", PHONE, { items: [{ serviceId, qty: 1 }] }, "x", other), 404, "not_found");
  await expectAppError(collectPayment(db, "ca-2", PHONE, { amountTl: 10 }, "x", other), 404, "not_found");
  await createSale(db, "ca-2", PHONE, { items: [{ serviceId, qty: 1 }], staffId: staffIds[1] }, "x", mine);
  const acc = (await getCustomerAccount(db, "ca-2", PHONE, mine))!;
  assert.equal(acc.sales.length, 1);
  assert.equal(acc.balanceTl, 1000, "satış kendi personel kaydına yazılır");
  await expectAppError(createSale(db, "ca-2", PHONE, { items: [{ serviceId, qty: 1 }] }, "x", { all: false, staffId: null }), 403, "forbidden");
});

// ---------- Sözleşmeler ----------
test("contracts: a default template exists; fields are filled from customer, business and appointment", async () => {
  const c = await import("../src/lib/contracts");
  const { serviceId } = await seedBookable("ct-1", 1, true);
  await createAppointment(db, "ct-1", appt(serviceId, "10:00", { payment: { amountTl: 200 }, customerEmail: "ayse@ornek.com" }), { publicBooking: false });
  const templates = await c.listTemplates(db, "ct-1");
  assert.equal(templates.length, 1, "varsayılan şablon");
  const tid = await c.saveTemplate(db, "ct-1", null, { title: "Kısa sözleşme", body: "{musteri_adi} / {hizmet} / {toplam_tutar} / {kalan_bakiye} / {musteri_eposta} / {bilinmeyen}" }, "x");
  const id = await c.createCustomerContract(db, "ct-1", PHONE, { templateId: tid }, "x");
  const got = (await c.getContract(db, "ct-1", id))!;
  assert.match(got.body, /^Ayşe Yılmaz \/ Saç kesimi \/ ₺500 \/ ₺300 \/ ayse@ornek\.com \/ \{bilinmeyen\}$/);
  assert.equal(got.status, "taslak");
  await c.updateContract(db, "ct-1", id, { title: "Kısa sözleşme", body: "Düzenlendi", status: "imzalandi" }, "x");
  const after = (await c.listCustomerContracts(db, "ct-1", PHONE))!;
  assert.equal(after[0].body, "Düzenlendi");
  assert.equal(after[0].status, "imzalandi");
  await expectAppError(c.updateContract(db, "ct-1", id, { title: "x", body: "" }, "x"), 422, "validation");
  await expectAppError(c.updateContract(db, "ct-1", id, { title: "Geçerli", body: "a", status: "bilinmiyor" }, "x"), 422, "validation");
  await c.deleteTemplate(db, "ct-1", tid, "x");
  assert.equal((await c.listCustomerContracts(db, "ct-1", PHONE))!.length, 1, "şablon silinse de sözleşme kalır");
  await c.deleteContract(db, "ct-1", id, "x");
  assert.equal((await c.listCustomerContracts(db, "ct-1", PHONE))!.length, 0);
});

test("contracts: staff cannot read or edit contracts of customers outside their scope; tenants are isolated", async () => {
  const c = await import("../src/lib/contracts");
  const { serviceId, staffIds } = await seedBookable("ct-2", 2, true);
  await createAppointment(db, "ct-2", appt(serviceId, "10:00", { staffId: staffIds[0] }), { publicBooking: false });
  const [tpl] = await c.listTemplates(db, "ct-2");
  const id = await c.createCustomerContract(db, "ct-2", PHONE, { templateId: tpl.id }, "x");
  const other = { all: false as const, staffId: staffIds[1] };
  assert.equal(await c.getContract(db, "ct-2", id, other), null);
  assert.equal(await c.listCustomerContracts(db, "ct-2", PHONE, other), null);
  await expectAppError(c.updateContract(db, "ct-2", id, { title: "Değişti", body: "x" }, "x", other), 404, "not_found");
  await expectAppError(c.createCustomerContract(db, "ct-2", PHONE, { templateId: tpl.id }, "x", other), 404, "not_found");
  assert.ok(await c.getContract(db, "ct-2", id, { all: false, staffId: staffIds[0] }));
  assert.equal(await c.getContract(db, "ct-1", id), null, "başka işletmenin sözleşmesi görünmez");
});

// ---------- Raporlar ve Excel ----------
test("reports: periods resolve in Istanbul time; custom ranges are bounded", async () => {
  const { parsePeriod } = await import("../src/lib/reports");
  const now = new Date("2030-05-14T21:30:00Z"); // İstanbul'da 15 Mayıs 00:30
  const ay = parsePeriod("ay", null, null, now);
  assert.deepEqual([ay.from, ay.to, ay.days, ay.prevFrom], ["2030-05-01", "2030-06-01", 31, "2030-03-31"]);
  const hafta = parsePeriod("hafta", null, null, now);
  assert.deepEqual([hafta.from, hafta.to], ["2030-05-13", "2030-05-20"], "pazartesi başlangıç");
  assert.deepEqual([parsePeriod("bugun", null, null, now).from], ["2030-05-15"]);
  const oz = parsePeriod("ozel", "2030-01-01", "2030-01-31", now);
  assert.deepEqual([oz.from, oz.to, oz.lastDay], ["2030-01-01", "2030-02-01", "2030-01-31"]);
  assert.equal(parsePeriod("ozel", "2030-02-01", "2030-01-01", now).donem, "ay", "ters aralık bu aya döner");
  assert.throws(() => parsePeriod("ozel", "2028-01-01", "2030-01-01", now));
  assert.equal(parsePeriod("dec", null, null, new Date("2030-12-10T10:00:00Z")).to, "2031-01-01");
});

test("reports: income, appointments, staff and customers add up for the period", async () => {
  const { getReport, parsePeriod } = await import("../src/lib/reports");
  const { setAppointmentOutcome } = await import("../src/lib/appointments");
  const { addLedgerEntry } = await import("../src/lib/ledger");
  const { createSale } = await import("../src/lib/customer-account");
  const { serviceId, staffIds } = await seedBookable("rp-1", 2, true);
  const a1 = await createAppointment(db, "rp-1", appt(serviceId, "10:00", { staffId: staffIds[0], payment: { amountTl: 100 } }), { publicBooking: false });
  const a2 = await createAppointment(db, "rp-1", appt(serviceId, "12:00", { staffId: staffIds[1], customerPhone: "05329990000", customerName: "Zeynep Kaya" }), { publicBooking: false });
  await createAppointment(db, "rp-1", appt(serviceId, "14:00", { staffId: staffIds[0], customerPhone: "05329990001", customerName: "Selin Ak" }), { publicBooking: false });
  await setAppointmentOutcome(db, "rp-1", a1.id, "tamamlandi", "x");
  await setAppointmentOutcome(db, "rp-1", a2.id, "gelmedi", "x");
  await createSale(db, "rp-1", PHONE, { items: [{ serviceId, qty: 1 }], payment: { amountTl: 200 } }, "x");
  await addLedgerEntry(db, "rp-1", { kind: "gider", category: "Kira", amountTl: 250 }, "x");
  const now = new Date();
  const cur = await getReport(db, "rp-1", parsePeriod("ay", null, null, now));
  assert.equal(cur.money.income, 700, "100 ön ödeme + 400 kalan (tamamlanınca) + 200 satış");
  assert.equal(cur.money.serviceIncome, 500);
  assert.equal(cur.money.saleIncome, 200);
  assert.equal(cur.money.expense, 250);
  assert.equal(cur.money.net, 450);
  assert.equal(cur.series.reduce((s, x) => s + x.income, 0), 700, "seri toplamı gelirle aynı");
  // Randevular 2030'da: o dönemin raporu
  const may = await getReport(db, "rp-1", parsePeriod("ozel", "2030-05-01", "2030-05-31"));
  assert.deepEqual([may.appts.total, may.appts.completed, may.appts.noShow, may.appts.upcoming], [3, 1, 1, 1]);
  assert.equal(may.appts.completedValue, 500);
  assert.equal(may.appts.missedValue, 500, "gelmeyen randevunun değeri");
  assert.equal(may.appts.noShowRate, 0.5);
  const s0 = may.staff.find((s) => s.id === staffIds[0])!;
  assert.deepEqual([s0.total, s0.completed, s0.value], [2, 1, 500]);
  assert.equal(may.customers.active, 3);
  assert.equal(may.customers.newCount, 3);
  assert.equal(cur.customers.openBalance, 800, "onaylı randevu 500 + satış kalanı 300");
});

test("excel: report workbook has all sheets; templates round-trip through import with validation", async () => {
  const ExcelJS = (await import("exceljs")).default;
  const { getReport, getReportRows, parsePeriod } = await import("../src/lib/reports");
  const x = await import("../src/lib/excel");
  const { listStaff } = await import("../src/lib/workspace");
  const { listLedger } = await import("../src/lib/ledger");
  const { serviceId } = await seedBookable("xl-1", 1, true);
  const p = parsePeriod("ay", null, null);
  const buf = await x.buildReportWorkbook("Salon", await getReport(db, "xl-1", p), await getReportRows(db, "xl-1", p));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as never);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ["Özet", "Randevular", "Personel", "Müşteriler", "Gelir-Gider", "Kategoriler"]);

  const fill = async (type: Parameters<typeof x.buildTemplate>[0], rows: unknown[][]) => {
    const w = new ExcelJS.Workbook();
    await w.xlsx.load((await x.buildTemplate(type)) as never);
    const ws = w.worksheets[0];
    ws.spliceRows(2, 1);
    for (const r of rows) ws.addRow(r);
    return x.parseUpload(await w.xlsx.writeBuffer() as ArrayBuffer, type);
  };
  // Müşteriler
  let rows = await fill("musteriler", [["Ayşe Yılmaz", "05321234567", "ayse@ornek.com", "1995-06-21"], ["X", "05321234568"], ["Elif Ak", "12345"]]);
  let r = await x.importRows(db, "xl-1", "musteriler", rows, { dryRun: true });
  assert.deepEqual([r.imported, r.errors.map((e) => e.row)], [1, [3, 4]]);
  const none = await withTenant(db, "xl-1", (tx) => tx.query("SELECT 1 FROM customer_profiles"));
  assert.equal(none.rows.length, 0, "deneme yazmaz");
  r = await x.importRows(db, "xl-1", "musteriler", rows, { dryRun: false });
  const cp = await withTenant(db, "xl-1", (tx) => tx.query<{ email: string; birth: string }>("SELECT email, birth_date::text AS birth FROM customer_profiles"));
  assert.deepEqual(cp.rows, [{ email: "ayse@ornek.com", birth: "1995-06-21" }]);
  // Personel: tekrar eden ad atlanır
  rows = await fill("personel", [["Personel 1", "Saç"], ["Merve Aydın", "Makyaj"], ["Merve Aydın", ""]]);
  r = await x.importRows(db, "xl-1", "personel", rows, { dryRun: false });
  assert.deepEqual([r.imported, r.skipped], [1, 2]);
  assert.equal((await listStaff(db, "xl-1")).length, 2);
  // Gelir-gider: tekrar yükleme çift kayıt yapmaz
  rows = await fill("gelir-gider", [["2030-01-15", "Gelir", "Saç kesimi", "", 750, "Kart", ""], ["01.02.2030", "Gider", "Kira", "Ocak", "1.250,50", "Havale", ""], ["2030-01-15", "Bilinmez", "x", "", 5, "", ""], ["2030-13-01", "Gelir", "x", "", 5, "", ""]]);
  r = await x.importRows(db, "xl-1", "gelir-gider", rows, { dryRun: false });
  assert.deepEqual([r.imported, r.errors.length], [2, 2]);
  const again = await x.importRows(db, "xl-1", "gelir-gider", rows, { dryRun: false });
  assert.deepEqual([again.imported, again.skipped], [0, 2]);
  const lv = await listLedger(db, "xl-1", { donem: "tumu" });
  assert.equal(lv.summary.income, 750);
  assert.equal(lv.summary.expense, 1250.5);
  // Randevular: hizmet adıyla eşleşir, geçmiş tarih ve bilinmeyen hizmet reddedilir
  rows = await fill("randevular", [[APPT_DATE, "10:00", "Ayşe Yılmaz", "05321234567", "saç KESİMİ", "", "not"], ["2020-01-01", "10:00", "Ayşe", "05321234567", "Saç kesimi", "", ""], [APPT_DATE, "11:00", "Ayşe", "05321234567", "Manikür", "", ""]]);
  r = await x.importRows(db, "xl-1", "randevular", rows, { dryRun: false });
  assert.equal(r.imported, 1);
  assert.deepEqual(r.errors.map((e) => e.row), [3, 4]);
  void serviceId;
  // Eksik zorunlu sütun
  const bad = new ExcelJS.Workbook();
  bad.addWorksheet("Müşteriler").addRow(["Ad Soyad"]);
  await expectAppError(x.parseUpload(await bad.xlsx.writeBuffer() as ArrayBuffer, "musteriler"), 422, "validation");
  await expectAppError(x.parseUpload(new TextEncoder().encode("bozuk").buffer as ArrayBuffer, "musteriler"), 422, "validation");
});

// ---------- Yayın durumu ----------
test("publish: profile saves keep the publish state; only the publish action changes it and updates the listing", async () => {
  const { saveProfile, setPublished, getProfile } = await import("../src/lib/workspace");
  await seedBookable("pub-1", 0, true);
  await setSector("pub-1", "sac-makyaj");
  const listed = async () => (await db.transaction((tx) => tx.query<{ published: boolean }>("SELECT published FROM booking_listings WHERE tenant_id = 'pub-1'"))).rows[0]?.published ?? false;
  assert.equal((await getProfile(db, "pub-1")).published, true);
  await saveProfile(db, "pub-1", { description: "Yeni tanıtım", phone: "", address: "", email: "" }, "x");
  assert.equal((await getProfile(db, "pub-1")).published, true, "yayın alanı gönderilmeyince korunur");
  assert.equal(await setPublished(db, "pub-1", { published: false }, "x"), false);
  assert.equal((await getProfile(db, "pub-1")).published, false);
  assert.equal(await listed(), false, "listeden kalkar");
  assert.equal((await getProfile(db, "pub-1")).description, "Yeni tanıtım", "diğer alanlara dokunulmaz");
  await setPublished(db, "pub-1", { published: true }, "x");
  assert.equal(await listed(), true);
  await expectAppError(setPublished(db, "pub-1", { published: "evet" }, "x"), 422, "validation");
});

// ---------- Takvim aboneliği (iCal) ----------
test("calendar feed: owners get all appointments, staff only theirs; rotate, leave and close revoke the link", async () => {
  const f = await import("../src/lib/calendar-feed");
  const { cancelAppointment } = await import("../src/lib/appointments");
  const { serviceId, staffIds } = await seedBookable("cf-1", 2, true);
  const owner = await createUser(db, "cf-owner@example.com", "şifre-cf-1234");
  const member = await createUser(db, "cf-staff@example.com", "şifre-cf-1234");
  await db.transaction(async (tx) => {
    await tx.query("INSERT INTO memberships (tenant_id, user_id, role) VALUES ('cf-1', $1, 'owner'), ('cf-1', $2, 'staff')", [owner, member]);
  });
  await withTenant(db, "cf-1", (tx) => tx.query("UPDATE staff SET user_id = $1 WHERE id = $2", [member, staffIds[1]]));
  const a1 = await createAppointment(db, "cf-1", appt(serviceId, "10:00", { staffId: staffIds[0], customerName: "Ayşe; Yılmaz, Test", note: "Satır1\nSatır2", payment: { amountTl: 100 } }), { publicBooking: false });
  await createAppointment(db, "cf-1", appt(serviceId, "11:00", { staffId: staffIds[1], customerName: "Zeynep Kaya" }), { publicBooking: false });
  await cancelAppointment(db, "cf-1", a1.id, "x");
  const now = new Date("2030-05-01T09:00:00Z");
  const of = await f.rotateFeed(db, "cf-1", owner, owner);
  const sf = await f.rotateFeed(db, "cf-1", member, member);
  assert.ok(/^[A-Za-z0-9_-]{32}$/.test(of.token));
  const ics = (await f.feedIcs(db, "cf-1", of.token, now))!;
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 2, "sahip tüm randevuları görür");
  assert.match(ics, /SUMMARY:Ayşe\\; Yılmaz\\, Test · Saç kesimi/, "özel karakterler kaçırılır");
  assert.match(ics, /STATUS:CANCELLED/, "iptal edilen randevu takvimden düşer");
  assert.match(ics, /DTSTART:20300514T070000Z/, "İstanbul 10:00 = 07:00 UTC");
  assert.ok(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75), "satırlar 75 baytı aşmaz");
  const sics = (await f.feedIcs(db, "cf-1", sf.token, now))!;
  assert.equal((sics.match(/BEGIN:VEVENT/g) ?? []).length, 1, "personel yalnızca kendi randevusunu görür");
  assert.match(sics, /Zeynep Kaya/);
  assert.ok((await f.getFeed(db, "cf-1", owner))!.lastFetchedAt, "son çekilme zamanı kaydedilir");
  assert.equal(await f.feedIcs(db, "cf-2", of.token, now), null, "başka işletme adresiyle çalışmaz");
  assert.equal(await f.feedIcs(db, "cf-1", "kısa", now), null);
  const old = of.token;
  await f.rotateFeed(db, "cf-1", owner, owner);
  assert.equal(await f.feedIcs(db, "cf-1", old, now), null, "yenilenen bağlantının eskisi geçersiz");
  await db.transaction((tx) => tx.query("DELETE FROM memberships WHERE tenant_id = 'cf-1' AND user_id = $1", [member]));
  assert.equal(await f.feedIcs(db, "cf-1", sf.token, now), null, "ekipten çıkarılan kullanıcının bağlantısı çalışmaz");
  await f.deleteFeed(db, "cf-1", owner, owner);
  assert.equal(await f.getFeed(db, "cf-1", owner), null);
});

// ---------- Stüdyo notları ----------
test("studio notes: add, complete, delete; validation; tenant isolation", async () => {
  const n = await import("../src/lib/studio-notes");
  await seedBookable("sn-1", 0, true);
  await seedBookable("sn-2", 0, true);
  const a = await n.addNote(db, "sn-1", { title: "Işık setini hazırla", body: "14:00 provadan önce" });
  await n.addNote(db, "sn-1", { title: "Albüm kargoya" });
  await n.setNoteDone(db, "sn-1", a.id, { done: true }, "x");
  const list = await n.listNotes(db, "sn-1");
  assert.equal(list.length, 2);
  assert.equal(list[0].title, "Albüm kargoya", "açık notlar önce");
  assert.equal(list[1].done, true);
  assert.equal((await n.listNotes(db, "sn-2")).length, 0, "başka işletmenin notları görünmez");
  await expectAppError(n.setNoteDone(db, "sn-2", a.id, { done: false }, "x"), 404, "not_found");
  await expectAppError(n.addNote(db, "sn-1", { title: "" }), 422, "validation");
  await expectAppError(n.setNoteDone(db, "sn-1", a.id, { done: "evet" }, "x"), 422, "validation");
  await n.deleteNote(db, "sn-1", a.id, "x");
  assert.equal((await n.listNotes(db, "sn-1")).length, 1);
});

// ---------- Müşteri portföyü ----------
test("customer portfolio: next appointment, paid progress, balance, contract and summary; staff scope", async () => {
  const { getPortfolio } = await import("../src/lib/customer-portfolio");
  const { createSale } = await import("../src/lib/customer-account");
  const c = await import("../src/lib/contracts");
  const { serviceId, staffIds } = await seedBookable("pf-1", 2, true);
  await createAppointment(db, "pf-1", appt(serviceId, "10:00", { staffId: staffIds[0], payment: { amountTl: 200 } }), { publicBooking: false });
  await createAppointment(db, "pf-1", appt(serviceId, "12:00", { staffId: staffIds[1], customerPhone: "05329990000", customerName: "Zeynep Kaya" }), { publicBooking: false });
  await createSale(db, "pf-1", PHONE, { items: [{ serviceId, qty: 1 }], payment: { amountTl: 500 } }, "x");
  const [tpl] = await c.listTemplates(db, "pf-1");
  const cid = await c.createCustomerContract(db, "pf-1", PHONE, { templateId: tpl.id }, "x");
  await c.updateContract(db, "pf-1", cid, { title: "Sözleşme", body: "x", status: "imzalandi" }, "x");
  const { rows, summary } = await getPortfolio(db, "pf-1", { all: true }, new Date("2030-05-10T09:00:00Z"));
  const ayse = rows.find((r) => r.name === "Ayşe Yılmaz")!;
  assert.equal(ayse.nextService, "Saç kesimi");
  assert.equal(ayse.billedTl, 1000, "randevu 500 + satış 500");
  assert.equal(ayse.paidTl, 700);
  assert.equal(ayse.balanceTl, 300);
  assert.equal(ayse.lifetimeTl, 700);
  assert.equal(ayse.contract, "imzalandi");
  assert.deepEqual([summary.customers, summary.activeContracts, summary.signedContracts, summary.balanceTl, summary.withBalance, summary.monthAppts], [2, 1, 1, 800, 2, 2]);
  const mine = await getPortfolio(db, "pf-1", { all: false, staffId: staffIds[1] }, new Date("2030-05-10T09:00:00Z"));
  assert.deepEqual(mine.rows.map((r) => r.name), ["Zeynep Kaya"], "personel yalnızca kendi müşterisini görür");
  assert.equal(mine.rows[0].lifetimeTl, 0, "personel kasa toplamını görmez");
  assert.equal(mine.summary.monthAppts, 1);
});

// ---------- Kasa özeti ----------
test("kasa overview: balance by method, month figures, upcoming balances and expense shares", async () => {
  const { getKasaOverview } = await import("../src/lib/kasa-overview");
  const { addLedgerEntry } = await import("../src/lib/ledger");
  const { serviceId } = await seedBookable("ko-1", 1, true);
  await addLedgerEntry(db, "ko-1", { kind: "gelir", method: "kart", items: [{ name: "Hizmet", amountTl: 1000 }] }, "x");
  await addLedgerEntry(db, "ko-1", { kind: "gelir", method: "nakit", items: [{ name: "Hizmet", amountTl: 400 }] }, "x");
  await addLedgerEntry(db, "ko-1", { kind: "gider", method: "havale", items: [{ name: "Kira", amountTl: 300 }, { name: "Malzeme", amountTl: 100 }] }, "x");
  const o0 = await getKasaOverview(db, "ko-1");
  assert.deepEqual(o0.balance, { total: 1000, nakit: 400, kart: 1000, havale: -400 });
  assert.equal(o0.month.income, 1400);
  assert.equal(o0.month.expense, 400);
  assert.equal(o0.months.length, 6);
  assert.deepEqual(o0.expenseCats.map((c) => [c.category, Math.round(c.share * 100)]), [["Kira", 75], ["Malzeme", 25]]);
  // Yaklaşan bakiye: 15 gün içindeki onaylı randevu
  const now = new Date(`${APPT_DATE}T06:00:00Z`);
  await createAppointment(db, "ko-1", appt(serviceId, "10:00", { payment: { amountTl: 150 } }), { publicBooking: false });
  const o1 = await getKasaOverview(db, "ko-1", new Date(now.getTime() - 3 * 86400000));
  assert.equal(o1.upcoming.length, 1);
  assert.equal(o1.upcoming[0].balance, 350);
  assert.equal(o1.upcomingTotal, 350);
});

// ---------- Hizmet paketleri ----------
test("service packages: features, cost, tag and active; inactive services cannot be booked or listed", async () => {
  const { listServices, updateService } = await import("../src/lib/workspace");
  const { getBookingPage } = await import("../src/lib/booking-public");
  const { serviceId } = await seedBookable("sv-1", 0, true);
  await updateService(db, "sv-1", serviceId, { name: "Saç kesimi", priceTl: 500, durationMin: 60, features: "Yıkama\nKesim\n\n Fön ", costTl: 150, tag: "Öne çıkan" }, "x");
  let [svc] = await listServices(db, "sv-1");
  assert.deepEqual(svc.features, ["Yıkama", "Kesim", "Fön"]);
  assert.deepEqual([svc.costTl, svc.tag, svc.active], [150, "Öne çıkan", true]);
  await updateService(db, "sv-1", serviceId, { name: "Saç kesimi", priceTl: 600, durationMin: 60 }, "x");
  [svc] = await listServices(db, "sv-1");
  assert.deepEqual([svc.priceTl, svc.costTl, svc.features.length], [600, 150, 3], "gönderilmeyen paket alanları korunur");
  await updateService(db, "sv-1", serviceId, { name: "Saç kesimi", priceTl: 600, durationMin: 60, active: false }, "x");
  await expectAppError(createAppointment(db, "sv-1", appt(serviceId, "10:00"), { publicBooking: true }), 422, "validation");
  const page = await getBookingPage(db, "sv-1");
  assert.equal(page?.services.length ?? 0, 0, "kapalı hizmet müşteri sayfasında görünmez");
  await expectAppError(updateService(db, "sv-1", serviceId, { name: "Saç kesimi", priceTl: 600, durationMin: 60, features: Array.from({ length: 13 }, (_, i) => `m${i}`) }, "x"), 422, "validation");
  await expectAppError(updateService(db, "sv-1", serviceId, { name: "Saç kesimi", priceTl: 600, durationMin: 60, costTl: -5 }, "x"), 422, "validation");
});

// ---------- Personel özeti ----------
test("staff overview: monthly tasks, next job, plan and money only for owners", async () => {
  const { getStaffOverview } = await import("../src/lib/staff-overview");
  const { setAppointmentOutcome } = await import("../src/lib/appointments");
  const { savePlan } = await import("../src/lib/payroll");
  const { serviceId, staffIds } = await seedBookable("so-1", 2, true);
  const a = await createAppointment(db, "so-1", appt(serviceId, "10:00", { staffId: staffIds[0] }), { publicBooking: false });
  await createAppointment(db, "so-1", appt(serviceId, "12:00", { staffId: staffIds[0] }), { publicBooking: false });
  await setAppointmentOutcome(db, "so-1", a.id, "tamamlandi", "x");
  await savePlan(db, "so-1", staffIds[0], { monthlySalaryTl: 20000, primPercent: 10, paymentDay: 5 }, "x");
  const now = new Date(`${APPT_DATE}T06:00:00Z`);
  const own = await getStaffOverview(db, "so-1", true, now);
  const s0 = own.rows.find((r) => r.id === staffIds[0])!;
  assert.deepEqual([s0.monthTotal, s0.monthDone, s0.weekTotal], [2, 1, 2]);
  assert.equal(s0.next?.service, "Saç kesimi");
  assert.deepEqual(s0.plan, { salaryTl: 20000, primPercent: 10 });
  assert.equal(own.summary.total, 2);
  const basic = await getStaffOverview(db, "so-1", false, now);
  assert.equal(basic.rows.find((r) => r.id === staffIds[0])!.plan, null, "para bilgisi yalnızca sahibe");
  assert.equal(basic.summary.monthIncome, 0);
});

// ---------- Albüm tasarımı ----------
test("albums: create, upload via signed local storage, layout, prepress DPI, client preview and decision", async () => {
  const { mkdtemp, writeFile, mkdir } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { dirname } = await import("node:path");
  process.env.LOCAL_STORAGE_DIR = await mkdtemp(`${tmpdir()}/weliste-album-`);
  const al = await import("../src/lib/albums");
  const { slotDpi, LAYOUTS } = await import("../src/lib/album-catalog");
  const { localVerify } = await import("../src/lib/storage");
  await seedBookable("al-1", 0, true);
  await setSector("al-1", "fotografci");
  await db.transaction((tx) => tx.query("UPDATE tenants SET plan = 'starter' WHERE id = 'al-1'"));
  const id = await al.createAlbum(db, "al-1", { title: "Ayşe ve Mehmet", clientName: "Ayşe", size: "30x60", spreads: 3 }, "x");
  await expectAppError(al.createAlbum(db, "al-1", { title: "X", size: "99x99" }, "x"), 422, "validation");
  await expectAppError(al.prepareUpload(db, "al-1", id, { mime: "application/pdf", bytes: 10 }), 422, "validation");
  await expectAppError(al.prepareUpload(db, "al-1", id, { mime: "image/jpeg", bytes: 70 * 1024 * 1024 }), 422, "validation");
  // Yükleme izni → imzalı adres → dosyayı yerel depoya yaz → kaydı onayla
  const up = await al.prepareUpload(db, "al-1", id, { mime: "image/jpeg", bytes: 2048 });
  assert.ok(up.key.startsWith(`t/al-1/album/${id}/`));
  const u = new URL(up.put.url, "http://x");
  assert.ok(localVerify("PUT", u.searchParams.get("key")!, Number(u.searchParams.get("exp")), Number(u.searchParams.get("max")), u.searchParams.get("sig")!), "imza doğrulanır");
  assert.equal(localVerify("PUT", up.key + "x", Number(u.searchParams.get("exp")), 2048, u.searchParams.get("sig")!), false, "başka anahtar için imza geçmez");
  await expectAppError(al.confirmUpload(db, "al-1", id, { key: up.key, filename: "a.jpg", mime: "image/jpeg", width: 6000, height: 4000 }), 422, "validation");
  const path = `${process.env.LOCAL_STORAGE_DIR}/${up.key}`;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, Buffer.alloc(2048, 1));
  await expectAppError(al.confirmUpload(db, "al-1", id, { key: "t/al-2/album/x/y.jpg", filename: "a.jpg", mime: "image/jpeg", width: 6000, height: 4000 }), 422, "validation");
  const assetId = await al.confirmUpload(db, "al-1", id, { key: up.key, thumbKey: up.thumbKey, filename: "IMG_4821.jpg", mime: "image/jpeg", width: 6000, height: 4000 }, "x");
  assert.equal(assetId, up.assetId);
  // Yerleşim: bilinmeyen dosya kimliği temizlenir
  await al.updateAlbum(db, "al-1", id, { spreads: [{ layout: "tam", photos: [assetId] }, { layout: "ikili", photos: [assetId, "yok"] }, { layout: "dortlu", photos: [] }] }, "x");
  let album = await al.getAlbum(db, "al-1", id);
  assert.deepEqual(album.spreads[1].photos, [assetId, null]);
  assert.equal(album.assets[0].filename, "IMG_4821.jpg");
  await expectAppError(al.updateAlbum(db, "al-1", id, { spreads: [{ layout: "bilinmez", photos: [] }] }, "x"), 422, "validation");
  // DPI: 6000 px tek panoramik 60 cm (23.6 inç) → ~254 DPI; yarım sayfa 30 cm → ~508 (yükseklik 4000/11.8 = 339)
  assert.equal(slotDpi("30x60", LAYOUTS.tam.slots[0], { width: 6000, height: 4000 }), 254);
  assert.equal(slotDpi("30x60", LAYOUTS.ikili.slots[0], { width: 6000, height: 4000 }), 339);
  const pp = al.prepress(album);
  assert.equal(pp.ready, false, "boş kutular var");
  assert.equal(pp.issues.filter((x) => x.kind === "bos").length, 5);
  // Müşteri önizlemesi taslakta kapalı; müşteriye gönderilince açılır
  await expectAppError(al.getPublicAlbum(db, "al-1", album.shareToken), 404, "not_found");
  await al.updateAlbum(db, "al-1", id, { status: "musteride", binding: { material: "Deri", color: "Petrol", coverText: "A & M", box: true } }, "x");
  const pub = await al.getPublicAlbum(db, "al-1", album.shareToken);
  assert.equal(pub.spreads.length, 3);
  assert.equal(pub.binding.material, "Deri");
  await expectAppError(al.clientDecision(db, "al-1", album.shareToken, { decision: "changes", note: "" }), 422, "validation");
  assert.equal(await al.clientDecision(db, "al-1", album.shareToken, { decision: "changes", note: "3. açılımda kapak fotoğrafını değiştirelim" }), "degisiklik");
  await expectAppError(al.clientDecision(db, "al-1", album.shareToken, { decision: "approve" }), 409, "not_awaiting");
  album = await al.getAlbum(db, "al-1", id);
  assert.equal(album.status, "degisiklik");
  assert.match(album.clientNote, /kapak/);
  // Dosya silinince açılımlardaki referans temizlenir
  await al.deleteAsset(db, "al-1", id, assetId, "x");
  album = await al.getAlbum(db, "al-1", id);
  assert.equal(album.spreads[0].photos[0], null);
  // Modül sektör dışı işletmede yok
  await seedBookable("al-2", 0, true);
  await expectAppError(al.listAlbums(db, "al-2"), 404, "not_found");
  await al.deleteAlbum(db, "al-1", id, "x");
  assert.equal((await al.listAlbums(db, "al-1")).length, 0);
});

test("albums: collage geometry, crop DPI, settings cleanup, customer link and delivery import", async () => {
  const { mkdtemp } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  process.env.LOCAL_STORAGE_DIR = await mkdtemp(`${tmpdir()}/weliste-album2-`);
  const al = await import("../src/lib/albums");
  const cat = await import("../src/lib/album-catalog");
  const dl = await import("../src/lib/delivery");
  const { imageSize } = await import("../src/lib/image-size");
  // Geometri: 60×30 cm açılımda 10 mm boşluklu ikili → dış kenar 10, orta 5+5
  const r = cat.spreadRects("30x60", { layout: "ikili", photos: [null, null], gap: 10 });
  assert.deepEqual(r.map((x) => [x.x, x.y, x.w, x.h]), [[10, 10, 285, 280], [305, 10, 285, 280]]);
  // Yakınlaştırma DPI'ı düşürür; 90° döndürme en-boyu değiştirir
  assert.equal(cat.photoDpi(600, 300, { width: 6000, height: 4000 }), 254);
  assert.equal(cat.photoDpi(600, 300, { width: 6000, height: 4000 }, { z: 2, x: 0, y: 0, rot: 0 }), 127);
  const rot = cat.placeImage(100, 100, 200, 100, { z: 1, x: 0, y: 0, rot: 90 });
  assert.equal(rot.swap, true);
  assert.deepEqual([rot.width, rot.height], [100, 200]);
  const pan = cat.placeImage(100, 100, 200, 100, { z: 1, x: 1, y: 0, rot: 0 });
  assert.equal(pan.left, 0, "x=1 sol kenarı gösterir");
  // Temizleme: aralık dışı değerler sınırlanır, bilinmeyen zemin atılır, serbest çerçeve sayısı şablonla eşleşmeli
  const clean = cat.cleanSpreads([
    { layout: "daginik", photos: ["a", "yok", null], crops: [{ z: 9, x: 5, y: -0.5, rot: 45 }, { z: 2 }, null], gap: 99, radius: 12, bg: "#ff00ff", border: 4, frames: [{ x: 0.1, y: 0.1, w: 0.3, h: 0.4, r: 80 }, { x: 0.5, y: 0.1, w: 0.3, h: 0.4 }, { x: 0.2, y: 0.5, w: 0.3, h: 0.4, r: -3 }] },
    { layout: "dortlu", photos: [], frames: [{ x: 0, y: 0, w: 1, h: 1 }], border: 5, bg: "#1f2a3a" },
  ], new Set(["a"]))!;
  assert.deepEqual(clean[0].photos, ["a", null, null]);
  assert.deepEqual(clean[0].crops, [{ z: 4, x: 1, y: -0.5, rot: 0 }, null, null]);
  assert.equal(clean[0].gap, 30);
  assert.equal(clean[0].radius, 12);
  assert.equal(clean[0].bg, undefined);
  assert.equal(clean[0].border, 4);
  assert.equal(clean[0].frames![0].r, 45);
  assert.equal(clean[1].frames, undefined, "ızgarada çerçeve tutulmaz");
  assert.equal(clean[1].border, undefined);
  assert.equal(clean[1].bg, "#1f2a3a");
  assert.equal(cat.cleanSpreads([{ layout: "daginik", photos: [], frames: [{ x: 0, y: 0, w: 1, h: 1 }] }], new Set())![0].frames, undefined, "eksik çerçeve listesi şablona döner");
  assert.equal(cat.cleanSpreads([{ layout: "toString", photos: [] }], new Set()), null);
  // Görüntü boyutu başlıktan
  const jpeg = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3, ...Array(20).fill(0)]);
  assert.deepEqual(imageSize(jpeg(1400, 933)), { width: 1400, height: 933 });
  const png = new Uint8Array(32); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 3, 0x20, 0, 0, 2, 0x58]);
  assert.deepEqual(imageSize(png), { width: 800, height: 600 });
  assert.equal(imageSize(new Uint8Array([1, 2, 3])), null);

  await seedBookable("ak-1", 0, true);
  await setSector("ak-1", "fotografci");
  await db.transaction((tx) => tx.query("UPDATE tenants SET plan = 'starter' WHERE id = 'ak-1'"));
  await expectAppError(al.createAlbum(db, "ak-1", { title: "Albüm", size: "30x60", clientPhone: "123" }, "x"), 422, "validation");
  const id = await al.createAlbum(db, "ak-1", { title: "Zeynep albümü", clientName: "Zeynep", clientPhone: "0532 111 22 33", size: "30x60", spreads: 2 }, "x");
  let album = await al.getAlbum(db, "ak-1", id);
  assert.equal(album.clientPhone, "905321112233");
  await al.updateAlbum(db, "ak-1", id, { clientPhone: "" }, "x");
  assert.equal((await al.getAlbum(db, "ak-1", id)).clientPhone, "");

  // Teslim galerisi: müşteri iki fotoğraf seçer, biri favori; seçilenler albüme aktarılır, ikinci aktarım tekrar etmez
  const data = `data:image/jpeg;base64,${Buffer.from(jpeg(1400, 933)).toString("base64")}`;
  const ses = await dl.createDeliverySession(db, "ak-1", { title: "Düğün seçimi", clientName: "Zeynep", photoLimit: 5 }, "x");
  const p1 = await dl.addDeliveryPhoto(db, "ak-1", ses.id, { image: data }, "x");
  const p2 = await dl.addDeliveryPhoto(db, "ak-1", ses.id, { image: data }, "x");
  await dl.addDeliveryPhoto(db, "ak-1", ses.id, { image: data }, "x");
  await dl.submitDeliverySelection(db, "ak-1", ses.token, { photoIds: [p1, p2], favorites: [p2] });
  const opts = await al.deliveryOptions(db, "ak-1", id);
  assert.equal(opts!.length, 1);
  assert.equal(opts![0].selectedCount, 2);
  assert.deepEqual(await al.importFromDelivery(db, "ak-1", id, { sessionId: ses.id, which: "favori" }, "x"), { imported: 1, skipped: 0 });
  assert.deepEqual(await al.importFromDelivery(db, "ak-1", id, { sessionId: ses.id }, "x"), { imported: 1, skipped: 1 });
  assert.equal((await al.deliveryOptions(db, "ak-1", id))![0].imported, 2);
  await expectAppError(al.importFromDelivery(db, "ak-1", id, { sessionId: "yok" }, "x"), 404, "not_found");
  album = await al.getAlbum(db, "ak-1", id);
  assert.equal(album.assets.length, 2);
  assert.deepEqual([album.assets[0].width, album.assets[0].height], [1400, 933]);
  assert.match(album.assets[0].source ?? "", /^delivery:/);
  assert.match(album.assets[0].filename, /^Düğün seçimi-00\d\.jpg$/);
  // Kolaj ayarları kaydedilir; yakınlaştırılmış kutu DPI kontrolüne yansır; dosya silinince kırpma da temizlenir
  const [a1, a2] = album.assets.map((a) => a.id);
  // Kapak görseli: albümün kendi dosyası olmalı; listede kapak adresi döner; dosya silinince kapak temizlenir
  await expectAppError(al.updateAlbum(db, "ak-1", id, { binding: { coverAssetId: "baska-dosya" } }, "x"), 422, "validation");
  await al.updateAlbum(db, "ak-1", id, { binding: { material: "Keten", color: "Petrol", coverText: "Z & C", box: false, coverAssetId: a1 } }, "x");
  assert.equal((await al.getAlbum(db, "ak-1", id)).binding.coverAssetId, a1);
  assert.ok((await al.listAlbums(db, "ak-1")).find((x) => x.id === id)?.coverUrl, "listede kapak görseli");
  await al.updateAlbum(db, "ak-1", id, { spreads: [{ layout: "ikili", photos: [a1, a2], crops: [{ z: 2, x: 0, y: 0, rot: 0 }, null], gap: 8, radius: 6, bg: "#f4efe6" }, { layout: "ciftegik", photos: [a2, null], border: 5 }] }, "x");
  album = await al.getAlbum(db, "ak-1", id);
  assert.equal(album.spreads[0].gap, 8);
  assert.equal(album.spreads[1].border, 5);
  const pp = al.prepress(album);
  const z = pp.issues.find((x) => x.spread === 1 && x.slot === 1)!;
  const n = pp.issues.find((x) => x.spread === 1 && x.slot === 2)!;
  assert.ok(z.dpi! < n.dpi!, "yakınlaştırma DPI'ı düşürür");
  await al.updateAlbum(db, "ak-1", id, { status: "musteride" }, "x");
  const pub = await al.getPublicAlbum(db, "ak-1", album.shareToken);
  assert.equal(pub.spreads[0].gap, 8);
  assert.equal(pub.photos[a1].width, 1400);
  await al.deleteAsset(db, "ak-1", id, a1, "x");
  assert.equal((await al.getAlbum(db, "ak-1", id)).binding.coverAssetId, null, "silinen dosya kapaktan kalkar");
  album = await al.getAlbum(db, "ak-1", id);
  assert.deepEqual(album.spreads[0].photos, [null, a2]);
  assert.equal(album.spreads[0].crops?.[0] ?? null, null);
  await al.deleteAlbum(db, "ak-1", id, "x");
});

test("platform admin: approval gates listing, subscription and payment changes are audited, campaigns and commissions", async () => {
  const ap = await import("../src/lib/admin-platform");
  const bl = await import("../src/lib/admin-billing");
  const { listAdminAudit } = await import("../src/lib/admin-audit");
  const { listSectorListings, getBookingPage } = await import("../src/lib/booking-public");
  const { saveAdminPackage } = await import("../src/lib/admin");
  const actor = { id: "adm-1", email: "yonetici@weliste.test" };
  await seedBookable("pa-1", 1, true);
  await setSector("pa-1", "fotografci");
  const { syncBookingListing } = await import("../src/lib/booking-listing");
  await syncBookingListing(db, "pa-1", "fotografci", "Randevu pa-1", "Test", "Açıklama", true);
  assert.ok((await listSectorListings(db, "fotografci")).some((l) => l.tenantId === "pa-1"));
  // Askıya alma gerekçe ister; askıdaki firma listelenmez ve sayfası açılmaz
  await expectAppError(ap.setTenantApproval(db, actor, "pa-1", { status: "suspended" }), 422, "validation");
  await ap.setTenantApproval(db, actor, "pa-1", { status: "suspended", note: "Belgeler eksik" });
  assert.ok(!(await listSectorListings(db, "fotografci")).some((l) => l.tenantId === "pa-1"));
  assert.equal(await getBookingPage(db, "pa-1"), null);
  assert.equal(await ap.isTenantApproved(db, "pa-1"), false);
  await ap.setTenantApproval(db, actor, "pa-1", { status: "approved" });
  assert.ok((await listSectorListings(db, "fotografci")).some((l) => l.tenantId === "pa-1"));
  // Üyelik değişikliği: kim, ne zaman, ne değişti
  await expectAppError(ap.updateSubscription(db, actor, "pa-1", { planStartedAt: "2027-02-01", planEndsAt: "2027-01-01" }), 422, "validation");
  await expectAppError(ap.updateSubscription(db, actor, "pa-1", { plan: "yok" }), 422, "validation");
  await ap.updateSubscription(db, actor, "pa-1", { plan: "enterprise", planStatus: "active", planStartedAt: "2027-01-01", planEndsAt: "2027-01-31" });
  const log = await listAdminAudit(db, { targetType: "tenant", targetId: "pa-1" });
  const sub = log.find((x) => x.action === "subscription.update")!;
  assert.equal(sub.actorEmail, "yonetici@weliste.test");
  assert.equal((sub.after as Record<string, unknown>).plan, "enterprise");
  assert.equal((sub.before as Record<string, unknown>).plan, "pro");
  assert.ok(log.some((x) => x.action === "tenant.suspended" && (x.after as Record<string, unknown>).note === "Belgeler eksik"));
  // Kampanya + ödeme: indirim, komisyon, üyelik uzatma, kullanım sınırı, iade
  await saveAdminPackage(db, "enterprise", { name: "Kurumsal", priceTl: 1000, modules: ["stats"], commissionPct: 10 }, actor);
  await expectAppError(bl.saveCampaign(db, actor, null, { title: "X", code: "a", discountType: "percent", discountValue: 150 }), 422, "validation");
  const cid = await bl.saveCampaign(db, actor, null, { title: "Açılış", code: "acilis25", discountType: "percent", discountValue: 25, packages: ["enterprise"], usageLimit: 1 });
  await expectAppError(bl.saveCampaign(db, actor, null, { title: "Kopya", code: "ACILIS25", discountType: "amount", discountValue: 5 }), 409, "duplicate_code");
  assert.deepEqual(bl.priceWithCampaign(1000, { discountType: "amount", discountValue: 1500 }), { discountTl: 1000, amountTl: 0 });
  const pid = await bl.createPayment(db, actor, { tenantId: "pa-1", packageId: "enterprise", periodStart: "2027-02-01", periodEnd: "2027-02-28", campaignCode: "ACILIS25", method: "havale", paidOn: "2027-02-01", extendSubscription: true });
  let pays = await bl.listPayments(db, { tenantId: "pa-1" });
  assert.deepEqual([pays[0].listTl, pays[0].discountTl, pays[0].amountTl, pays[0].commissionTl], [1000, 250, 750, 75]);
  const t = (await ap.listAdminTenants(db)).find((x) => x.id === "pa-1")!;
  assert.equal(t.planEndsAt, "2027-02-28", "üyelik dönem sonuna uzadı");
  await expectAppError(bl.createPayment(db, actor, { tenantId: "pa-1", packageId: "enterprise", periodStart: "2027-03-01", periodEnd: "2027-03-31", campaignCode: "ACILIS25", method: "havale", paidOn: "2027-03-01" }), 422, "validation");
  await expectAppError(bl.createPayment(db, actor, { tenantId: "pa-1", packageId: "starter", periodStart: "2027-03-01", periodEnd: "2027-03-31", campaignCode: "ACILIS25", method: "havale" }), 422, "validation");
  let rep = await bl.commissionReport(db, 2027);
  assert.equal(rep.totals.commissionTl, 75);
  assert.equal(rep.months[1].amountTl, 750);
  await bl.setPaymentStatus(db, actor, pid, { status: "refunded" });
  rep = await bl.commissionReport(db, 2027);
  assert.equal(rep.totals.commissionTl, 0, "iade komisyondan düşer");
  await bl.setCommissionRate(db, actor, "enterprise", { pct: 12.5 });
  await expectAppError(bl.setCommissionRate(db, actor, "enterprise", { pct: 101 }), 422, "validation");
  await bl.deletePayment(db, actor, pid);
  pays = await bl.listPayments(db, { tenantId: "pa-1" });
  assert.equal(pays.length, 0);
  await bl.deleteCampaign(db, actor, cid);
  const all = await listAdminAudit(db, { limit: 500 });
  for (const a of ["payment.create", "payment.refund", "payment.delete", "campaign.create", "campaign.delete", "commission.update", "package.update"]) assert.ok(all.some((x) => x.action === a), a);
  const r = await ap.platformReport(db, 3);
  assert.equal(r.months.length, 3);
  assert.ok(r.totals.tenants >= 1);
});

test("platform admin: categories, announcements, pages, reviews and support tickets", async () => {
  const ap = await import("../src/lib/admin-platform");
  const ct = await import("../src/lib/admin-content");
  const sp = await import("../src/lib/support");
  const bp = await import("../src/lib/business-profile");
  const actor = { id: "adm-1", email: "yonetici@weliste.test" };
  // Kategori: ad değişir, pasif kategori sitede görünmez
  await expectAppError(ap.saveSectorSetting(db, actor, "yok", {}), 404, "not_found");
  await ap.saveSectorSetting(db, actor, "organizasyon", { label: "Organizasyon firmaları", intro: "Etkinlik", listingNoun: "Organizatörler", active: false, sort: 9 });
  const pub = await ap.publicSectors(db);
  assert.ok(!pub.some((x) => x.key === "organizasyon"));
  assert.equal((await ap.listSectorSettings(db)).find((x) => x.key === "organizasyon")!.label, "Organizasyon firmaları");
  await ap.saveSectorSetting(db, actor, "organizasyon", { label: "Organizasyon", intro: "", listingNoun: "Organizasyon firmaları", active: true, sort: 2 });
  // Duyurular: hedef sektör ve zaman
  await expectAppError(ct.saveAnnouncement(db, actor, null, { title: "x" }), 422, "validation");
  await ct.saveAnnouncement(db, actor, null, { title: "Bakım", body: "Gece bakım", level: "warning", audience: "all" });
  await ct.saveAnnouncement(db, actor, null, { title: "Fotoğrafçılara", audience: "fotografci" });
  await ct.saveAnnouncement(db, actor, null, { title: "Gelecek", audience: "all", startsAt: new Date(Date.now() + 86400000).toISOString() });
  assert.deepEqual((await ct.activeAnnouncements(db, "fotografci")).map((a) => a.title).sort(), ["Bakım", "Fotoğrafçılara"]);
  assert.deepEqual((await ct.activeAnnouncements(db, "sac-makyaj")).map((a) => a.title), ["Bakım"]);
  // Sayfalar: adres doğrulama, tekrar, yalnız yayındakiler açılır
  await expectAppError(ct.savePage(db, actor, null, { slug: "Hakkımızda!", title: "Hakkımızda" }), 422, "validation");
  const pg = await ct.savePage(db, actor, null, { slug: "hakkimizda", title: "Hakkımızda", body: "## Biz\n\nMerhaba", published: false });
  await expectAppError(ct.savePage(db, actor, null, { slug: "hakkimizda", title: "Kopya" }), 409, "duplicate_slug");
  assert.equal(await ct.getPublishedPage(db, "hakkimizda"), null);
  await ct.savePage(db, actor, pg, { slug: "hakkimizda", title: "Hakkımızda", body: "## Biz", published: true });
  assert.equal((await ct.getPublishedPage(db, "hakkimizda"))!.title, "Hakkımızda");
  await ct.deletePage(db, actor, pg);
  assert.equal(await ct.getPublishedPage(db, "hakkimizda"), null);
  // Yorum denetimi: yönetici tüm firmaların yorumlarını görür ve yayınlar
  await seedBookable("pc-1", 0, true);
  await setSector("pc-1", "sac-makyaj");
  await bp.addPublicReview(db, "pc-1", { name: "Ece", rating: 5, body: "Harika" });
  const rv = (await ap.listAllReviews(db, "pending")).find((x) => x.tenantId === "pc-1")!;
  assert.equal(rv.body, "Harika");
  await ap.moderateReview(db, actor, rv.id, { status: "shown" });
  assert.equal((await ap.listAllReviews(db, "shown")).some((x) => x.id === rv.id), true);
  await ap.deleteReview(db, actor, rv.id);
  // Destek: firma açar, başka firma göremez, yönetici yanıtlar
  await seedBookable("pc-2", 0, true);
  const tid = await sp.createTicket(db, "pc-1", { id: "u-1", email: "sahip@pc1.test" }, { subject: "Fatura sorusu", category: "odeme", body: "Faturamı nereden alırım?" });
  await expectAppError(sp.createTicket(db, "pc-1", { id: "u-1", email: "x" }, { subject: "a", body: "b" }), 422, "validation");
  assert.equal((await sp.listTenantTickets(db, "pc-2")).length, 0);
  await expectAppError(sp.getTenantTicket(db, "pc-2", tid), 404, "not_found");
  assert.ok((await sp.listAllTickets(db, "open")).some((x) => x.id === tid && x.tenantName === "Randevu pc-1"));
  await sp.adminTicketAction(db, actor, tid, { body: "Panel > Ayarlar bölümünden." });
  let tk = await sp.getTenantTicket(db, "pc-1", tid);
  assert.equal(tk.ticket.status, "answered");
  assert.deepEqual(tk.messages.map((m) => m.fromAdmin), [false, true]);
  await sp.tenantReply(db, "pc-1", { email: "sahip@pc1.test" }, tid, { body: "Teşekkürler" });
  assert.equal((await sp.getTenantTicket(db, "pc-1", tid)).ticket.status, "open");
  await sp.tenantReply(db, "pc-1", { email: "sahip@pc1.test" }, tid, { close: true });
  tk = await sp.getTenantTicket(db, "pc-1", tid);
  assert.equal(tk.ticket.status, "closed");
});

test("signup: closed signups are refused; new firms wait for approval; inactive categories cannot be chosen", async () => {
  const { signup } = await import("../src/lib/auth");
  const { saveSiteSetting } = await import("../src/lib/site");
  const ap = await import("../src/lib/admin-platform");
  const r = await signup(db, { email: "onay@ornek.com", password: "cok-guclu-sifre", tenantName: "Onay Salon", city: "Bursa", district: "Nilüfer", ownerName: "Ayşe Yılmaz", sector: "dugun-salonu" }, "ip-onay-1");
  const t = (await ap.listAdminTenants(db)).find((x) => x.id === r.tenantId)!;
  assert.equal(t.approvalStatus, "pending");
  assert.equal(t.planStatus, "trial");
  await ap.saveSectorSetting(db, undefined, "dugun-salonu", { label: "Düğün salonu", intro: "", listingNoun: "Düğün salonları", active: false, sort: 0 });
  await expectAppError(signup(db, { email: "pasif@ornek.com", password: "cok-guclu-sifre", tenantName: "Pasif", city: "Bursa", district: "Nilüfer", ownerName: "Ayşe Yılmaz", sector: "dugun-salonu" }, "ip-onay-2"), 422, "validation");
  await ap.saveSectorSetting(db, undefined, "dugun-salonu", { label: "Düğün salonu", intro: "", listingNoun: "Düğün salonları", active: true, sort: 0 });
  await saveSiteSetting(db, "general", { contactEmail: "", contactPhone: "", signupsOpen: false, requireApproval: true, maintenanceNote: "" });
  await expectAppError(signup(db, { email: "kapali@ornek.com", password: "cok-guclu-sifre", tenantName: "Kapalı", city: "Bursa", district: "Nilüfer", ownerName: "Ayşe Yılmaz", sector: "fotografci" }, "ip-onay-3"), 403, "signups_closed");
  await saveSiteSetting(db, "general", { contactEmail: "destek@weliste.test", contactPhone: "", signupsOpen: true, requireApproval: false, maintenanceNote: "" });
  const r2 = await signup(db, { email: "direkt@ornek.com", password: "cok-guclu-sifre", tenantName: "Direkt", city: "Bursa", district: "Nilüfer", ownerName: "Ayşe Yılmaz", sector: "fotografci" }, "ip-onay-4");
  assert.equal((await ap.listAdminTenants(db)).find((x) => x.id === r2.tenantId)!.approvalStatus, "approved");
  // Logo: yalnız raster veri URL'si
  await expectAppError(saveSiteSetting(db, "brand", { siteName: "W", desktopLogo: "data:image/svg+xml;base64,PHN2Zz4=", mobileLogo: "", logoHeight: 32, showName: true }), 422, "validation");
  await saveSiteSetting(db, "brand", { siteName: "Weliste", desktopLogo: "data:image/png;base64,iVBORw0KGgo=", mobileLogo: "", logoHeight: 40, showName: false });
  await saveSiteSetting(db, "general", { contactEmail: "", contactPhone: "", signupsOpen: true, requireApproval: true, maintenanceNote: "" });
});

test("tiff: uncompressed RGB with DPI tags; RGBA bands are written row by row", async () => {
  const { createTiff, tiffSize } = await import("../src/lib/tiff");
  const t = createTiff(3, 2, 300);
  const px = (r: number, g: number, b: number) => [r, g, b, 255];
  t.addRows(new Uint8Array([...px(1, 2, 3), ...px(4, 5, 6), ...px(7, 8, 9)]), 1);
  assert.throws(() => t.done(), /incomplete/);
  t.addRows(new Uint8Array([...px(10, 11, 12), ...px(13, 14, 15), ...px(16, 17, 18)]), 1);
  assert.throws(() => t.addRows(new Uint8Array(12), 1), /rows/);
  const buf = t.done();
  assert.equal(buf.length, tiffSize(3, 2));
  const v = new DataView(buf.buffer);
  assert.equal(String.fromCharCode(buf[0], buf[1]), "II");
  assert.equal(v.getUint16(2, true), 42);
  const ifd = v.getUint32(4, true);
  const n = v.getUint16(ifd, true);
  const tags = new Map<number, { type: number; value: number }>();
  for (let i = 0; i < n; i++) { const o = ifd + 2 + i * 12; const type = v.getUint16(o + 2, true); tags.set(v.getUint16(o, true), { type, value: type === 3 ? v.getUint16(o + 8, true) : v.getUint32(o + 8, true) }); }
  assert.equal(tags.get(256)!.value, 3);
  assert.equal(tags.get(257)!.value, 2);
  assert.equal(tags.get(259)!.value, 1, "sıkıştırmasız");
  assert.equal(tags.get(296)!.value, 2, "inç");
  assert.equal(v.getUint32(tags.get(282)!.value, true), 300, "DPI");
  const data = tags.get(273)!.value;
  assert.deepEqual([...buf.slice(data, data + 18)], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18], "alfa atılır, sıra korunur");
  const ids = [...tags.keys()];
  assert.deepEqual(ids, [...ids].sort((a, b) => a - b), "etiketler artan sırada");
  const { spreadPixels } = await import("../src/lib/album-render");
  assert.deepEqual(spreadPixels("30x60", { dpi: 300, bleedMm: 0 }), { width: 7087, height: 3543 });
  assert.deepEqual(spreadPixels("30x60", { dpi: 300, bleedMm: 3 }), { width: 7157, height: 3614 });
});

// ---------- Taksit planı, müşteri etkinlik bilgileri, personel yetkileri, paket alanları (2026-12-02) ----------
test("installments: payments are applied oldest-due first; statuses and plan replace", async () => {
  const { allocate, getInstallmentPlan, saveInstallmentPlan } = await import("../src/lib/installments");
  const rows = [
    { id: "a", title: "Kapora", dueDate: "2026-10-20", amountTl: 15000 },
    { id: "b", title: "2. dilim", dueDate: "2026-11-05", amountTl: 10000 },
    { id: "c", title: "Kalan", dueDate: "2026-12-10", amountTl: 9500 },
  ];
  const r = allocate(rows, 20000, "2026-12-02");
  assert.deepEqual(r.map((x) => [x.status, x.paidTl]), [["odendi", 15000], ["gecikti", 5000], ["bekliyor", 0]], "kısmi ödenmiş ve vadesi geçmiş dilim gecikmiştir");
  assert.deepEqual(allocate(rows, 40000, "2026-12-02").map((x) => x.status), ["odendi", "odendi", "odendi"], "fazla ödeme dilimleri aşmaz");

  const { createCustomer } = await import("../src/lib/customers");
  await seedTenant(db, "ip-1", "Taksit Stüdyo");
  await createCustomer(db, "ip-1", { name: "Zeynep Aydın", phone: "05324119024" }, "a");
  const phone = "905324119024";
  await expectAppError(saveInstallmentPlan(db, "ip-1", phone, { items: [{ title: "", dueDate: "2026-13-01", amountTl: -1 }] }), 422, "validation");
  await saveInstallmentPlan(db, "ip-1", phone, { items: rows.map((x) => ({ title: x.title, dueDate: x.dueDate, amountTl: String(x.amountTl) })) }, "a");
  await withTenant(db, "ip-1", (tx) => tx.query(
    "INSERT INTO ledger_entries (id, tenant_id, kind, category, amount_tl, method, customer_phone, receipt_no) VALUES ('le-1', 'ip-1', 'gelir', 'Tahsilat', 18000, 'havale', $1, 'SS-1'), ('le-2', 'ip-1', 'gider', 'Kira', 9999, 'nakit', NULL, 'SS-2')",
    [phone]));
  const plan = await getInstallmentPlan(db, "ip-1", phone);
  assert.ok(plan);
  assert.equal(plan.totalTl, 34500);
  assert.equal(plan.receivedTl, 18000, "yalnızca bu müşterinin gelirleri sayılır");
  assert.equal(plan.coveredTl, 18000);
  assert.equal(plan.remainingTl, 16500);
  assert.equal(plan.items[0].status, "odendi");
  assert.equal(plan.nextDue?.title, "2. dilim");
  assert.equal(plan.lastPayment?.method, "havale");
  // Başka işletme bu planı göremez (RLS).
  const other = await getInstallmentPlan(db, "t-a", phone);
  assert.deepEqual([other?.items.length ?? 0, other?.receivedTl ?? 0], [0, 0], "diğer işletmenin dilim ve ödemeleri görünmez");
  await saveInstallmentPlan(db, "ip-1", phone, { items: [] }, "a");
  assert.equal((await getInstallmentPlan(db, "ip-1", phone))!.items.length, 0, "boş liste planı siler");
});

test("customers: event date, venue and tags are saved, kept when omitted and merged", async () => {
  const { createCustomer, saveCustomerProfile, getCustomerDetail, mergeCustomers } = await import("../src/lib/customers");
  await seedTenant(db, "ev-1", "Etkinlik Stüdyo");
  await createCustomer(db, "ev-1", { name: "Caner", phone: "05320000001" }, "a");
  await createCustomer(db, "ev-1", { name: "Caner 2", phone: "05320000002" }, "a");
  await saveCustomerProfile(db, "ev-1", "905320000001", { name: "Caner", eventDate: "2027-07-18", venue: "Korupark Botanik Bahçesi", tags: "VIP, #Drone, VIP" }, "a");
  let d = await getCustomerDetail(db, "ev-1", "905320000001");
  assert.equal(d!.eventDate, "2027-07-18");
  assert.equal(d!.venue, "Korupark Botanik Bahçesi");
  assert.deepEqual(d!.tags, ["VIP", "Drone"], "tekrar ve # temizlenir");
  // Eski istemci yalnızca temel alanları gönderir: etkinlik bilgileri korunur.
  await saveCustomerProfile(db, "ev-1", "905320000001", { name: "Caner Aydın", email: "" }, "a");
  d = await getCustomerDetail(db, "ev-1", "905320000001");
  assert.equal(d!.name, "Caner Aydın");
  assert.equal(d!.eventDate, "2027-07-18");
  assert.deepEqual(d!.tags, ["VIP", "Drone"]);
  await expectAppError(saveCustomerProfile(db, "ev-1", "905320000001", { name: "x", eventDate: "18.07.2027" }), 422, "validation");
  await expectAppError(saveCustomerProfile(db, "ev-1", "905320000001", { name: "x", tags: Array.from({ length: 13 }, (_, i) => `t${i}`) }), 422, "validation");
  await saveCustomerProfile(db, "ev-1", "905320000002", { name: "Caner 2", eventDate: null, venue: "", tags: [] }, "a");
  await mergeCustomers(db, "ev-1", "905320000001", "905320000002", "a");
  d = await getCustomerDetail(db, "ev-1", "905320000002");
  assert.equal(d!.eventDate, "2027-07-18", "boş hedefe kaynaktaki etkinlik bilgisi taşınır");
  assert.equal(d!.venue, "Korupark Botanik Bahçesi");
});

test("staff permissions: color, view-all, finance and hidden phones; inactive or unlinked staff gets nothing", async () => {
  const { permsFor, assertFinance, maskPhone } = await import("../src/lib/staff-perms");
  const { updateStaff } = await import("../src/lib/workspace");
  await seedTenant(db, "sp-1", "Yetki Stüdyo");
  const uid = await createUser(db, "yetki-personel@example.com", "sifre-yetki-123");
  await db.transaction((tx) => tx.query("INSERT INTO memberships (tenant_id, user_id, role) VALUES ('sp-1', $1, 'staff')", [uid]));
  await addStaff(db, "sp-1", { name: "Caner Korkmaz", role: "Fotoğrafçı", color: "#0E3A47", finance: true });
  const st = (await listStaff(db, "sp-1"))[0];
  assert.equal(st.color, "#0E3A47");
  assert.equal(st.finance, true);
  assert.equal(st.viewAll, false);
  await expectAppError(updateStaff(db, "sp-1", st.id, { color: "red" }), 422, "validation");
  let p = await permsFor(db, "sp-1", uid, "staff");
  assert.equal(p.finance, false, "hesap bağlı değilse yetki yok");
  await updateStaff(db, "sp-1", st.id, { userId: uid, viewAll: true, hidePhones: true }, "o");
  p = await permsFor(db, "sp-1", uid, "staff");
  assert.deepEqual([p.viewAll, p.finance, p.hidePhones, p.staffId], [true, true, true, st.id]);
  assert.equal((await listStaff(db, "sp-1"))[0].color, "#0E3A47", "gönderilmeyen renk korunur");
  await updateStaff(db, "sp-1", st.id, { finance: false }, "o");
  await expectAppError(assertFinance(db, "sp-1", uid, "staff"), 403, "forbidden");
  await updateStaff(db, "sp-1", st.id, { active: false, finance: true }, "o");
  assert.equal((await permsFor(db, "sp-1", uid, "staff")).finance, false, "pasif personel yetkisiz");
  assert.equal((await permsFor(db, "sp-1", uid, "owner")).finance, true);
  assert.equal(maskPhone("905321234567"), "+90 532 *** ** 67");
  const audits = await listAudit(db, "sp-1");
  assert.ok(audits.some((a) => a.action === "staff.update" && JSON.stringify(a).includes("permsBefore")), "yetki değişikliği denetim kaydına yazılır");
});

test("services: package kind, duration type, deposit, VAT and deliverables; omitted fields are kept", async () => {
  const { updateService } = await import("../src/lib/workspace");
  await seedTenant(db, "pk-1", "Paket Stüdyo");
  await expectAppError(addService(db, "pk-1", { name: "VIP Paket", priceTl: 1000, durationMin: 600, depositTl: 2000 }), 422, "validation");
  await expectAppError(addService(db, "pk-1", { name: "VIP Paket", priceTl: 1000, durationMin: 600, vatRate: 18 }), 422, "validation");
  await addService(db, "pk-1", {
    name: "VIP Düğün Hikayesi", priceTl: 38500, durationMin: 600, kind: "paket", durationType: "tam", depositTl: "10000", vatRate: 20, vatIncluded: true,
    deliverables: [{ name: "35×65 cm panoramik albüm", qty: "25 yaprak" }, { name: "", qty: "boş satır atılır" }],
  });
  let s = (await listServices(db, "pk-1"))[0];
  assert.deepEqual([s.kind, s.durationType, s.depositTl, s.vatRate, s.vatIncluded], ["paket", "tam", 10000, 20, true]);
  assert.deepEqual(s.deliverables, [{ name: "35×65 cm panoramik albüm", qty: "25 yaprak" }]);
  // Satış anahtarı gibi kısmi güncellemeler yeni alanları silmez.
  await updateService(db, "pk-1", s.id, { name: s.name, priceTl: s.priceTl, durationMin: s.durationMin, active: false });
  s = (await listServices(db, "pk-1"))[0];
  assert.equal(s.active, false);
  assert.equal(s.depositTl, 10000);
  assert.equal(s.deliverables.length, 1);
  await updateService(db, "pk-1", s.id, { name: s.name, priceTl: s.priceTl, durationMin: 60, kind: "hizmet", durationType: "saatlik", vatRate: 0, deliverables: [] });
  s = (await listServices(db, "pk-1"))[0];
  assert.deepEqual([s.kind, s.durationType, s.vatRate, s.deliverables.length], ["hizmet", "saatlik", 0, 0]);
});

test("pay account: Turkish IBAN with mod-97 check, holder required, owner-only storage per tenant", async () => {
  const { normalizeIban, savePayAccount, getPayAccount, formatIban } = await import("../src/lib/pay-account");
  assert.equal(normalizeIban("tr33 0006 1005 1978 6457 8413 26"), "TR330006100519786457841326");
  assert.equal(normalizeIban("TR330006100519786457841327"), null, "kontrol hanesi hatalı");
  assert.equal(normalizeIban("DE89370400440532013000"), null, "yalnızca TR");
  assert.equal(normalizeIban(""), "");
  await seedTenant(db, "iban-1", "IBAN Stüdyo");
  await expectAppError(savePayAccount(db, "iban-1", { iban: "TR330006100519786457841326", holder: "" }), 422, "validation");
  await savePayAccount(db, "iban-1", { iban: "TR33 0006 1005 1978 6457 8413 26", holder: "IBAN Stüdyo Ltd.", bank: "Garanti BBVA" }, "o");
  const a = await getPayAccount(db, "iban-1");
  assert.equal(a.iban, "TR330006100519786457841326");
  assert.equal(formatIban(a.iban), "TR33 0006 1005 1978 6457 8413 26");
  assert.equal((await getPayAccount(db, "t-a")).iban, "", "diğer işletme göremez");
  const audits = await listAudit(db, "iban-1");
  assert.ok(audits.some((x) => x.action === "profile.pay_account" && !JSON.stringify(x).includes("0519786457")), "denetim kaydında IBAN'ın tamamı yok");
});

test("service performance: most booked service this month and average booked price vs last month", async () => {
  const { servicePerformance } = await import("../src/lib/service-performance");
  await seedTenant(db, "perf-1", "Performans Stüdyo");
  await withTenant(db, "perf-1", async (tx) => {
    await tx.query("INSERT INTO services (id, tenant_id, name, price_tl, duration_min) VALUES ('pf-s1', 'perf-1', 'Dış Çekim', 1000, 60), ('pf-s2', 'perf-1', 'Klip', 3000, 60)");
    const ins = (id: string, svc: string, name: string, at: string, status = "onaylandi", price: number | null = null) => tx.query(
      "INSERT INTO appointments (id, tenant_id, service_id, service_name, customer_name, customer_phone, starts_at, ends_at, status, service_price_tl) VALUES ($1, 'perf-1', $2, $3, 'Müşteri', '905550000000', $4, $4::timestamptz + interval '1 hour', $5, $6)",
      [id, svc, name, at, status, price]);
    await ins("pf-a1", "pf-s1", "Dış Çekim", "2026-12-03T10:00:00+03:00");
    await ins("pf-a2", "pf-s1", "Dış Çekim", "2026-12-04T10:00:00+03:00");
    await ins("pf-a3", "pf-s2", "Klip", "2026-12-05T10:00:00+03:00");
    await ins("pf-a4", "pf-s2", "Klip", "2026-12-06T10:00:00+03:00", "iptal");
    await ins("pf-a5", "pf-s1", "Dış Çekim", "2026-11-10T10:00:00+03:00", "tamamlandi", 500);
  });
  const p = await servicePerformance(db, "perf-1", new Date("2026-12-15T12:00:00+03:00"));
  assert.deepEqual(p.top, { name: "Dış Çekim", count: 2 }, "iptal sayılmaz");
  assert.equal(p.avgTl, Math.round((1000 + 1000 + 3000) / 3));
  assert.equal(p.prevAvgTl, 500, "randevudaki fiyat önceliklidir");
});

test("ledger: a single day can be listed and the week strip gets daily totals", async () => {
  const { listLedger, addLedgerEntry, ledgerWeek } = await import("../src/lib/ledger");
  await seedTenant(db, "lw-1", "Hafta Kasa");
  await addLedgerEntry(db, "lw-1", { kind: "gelir", items: [{ name: "Çekim", amountTl: 1000 }], method: "nakit", occurredAt: "2026-11-30" }, "o");
  await addLedgerEntry(db, "lw-1", { kind: "gider", items: [{ name: "Kira", amountTl: 400 }], method: "havale", occurredAt: "2026-12-02" }, "o");
  const d1 = await listLedger(db, "lw-1", { gun: "2026-11-30" });
  assert.deepEqual(d1.entries.map((e) => e.category), ["Çekim"], "yalnızca seçilen gün");
  assert.equal((await listLedger(db, "lw-1", { gun: "2026-12-01" })).entries.length, 0);
  assert.equal((await listLedger(db, "lw-1", { gun: "bozuk", donem: "tumu" })).entries.length, 2, "geçersiz gün yok sayılır");
  const w = await ledgerWeek(db, "lw-1", "2026-12-02");
  assert.equal(w.length, 7);
  assert.equal(w[0].day, "2026-11-30", "hafta pazartesi başlar");
  assert.deepEqual([w[0].income, w[2].expense, w[1].income], [1000, 400, 0]);
});

test("staff: profile photo is validated and kept; online means a linked account seen in the last 5 minutes", async () => {
  const { updateStaff } = await import("../src/lib/workspace");
  await seedTenant(db, "ph-1", "Foto Stüdyo");
  await addStaff(db, "ph-1", { name: "Merve Aydın", photo: "data:image/png;base64,iVBORw0KGgo=" });
  let st = (await listStaff(db, "ph-1"))[0];
  assert.equal(st.photo, "data:image/png;base64,iVBORw0KGgo=");
  assert.equal(st.online, false, "hesap bağlı değil");
  await expectAppError(updateStaff(db, "ph-1", st.id, { photo: "javascript:alert(1)" }), 422, "validation");
  await updateStaff(db, "ph-1", st.id, { role: "Fotoğrafçı" });
  assert.ok((await listStaff(db, "ph-1"))[0].photo, "gönderilmeyen fotoğraf korunur");
  const uid = await createUser(db, "online-personel@example.com", "sifre-online-123");
  await db.transaction((tx) => tx.query("INSERT INTO memberships (tenant_id, user_id, role) VALUES ('ph-1', $1, 'staff')", [uid]));
  await updateStaff(db, "ph-1", st.id, { userId: uid, photo: null });
  st = (await listStaff(db, "ph-1"))[0];
  assert.equal(st.photo, null, "null fotoğrafı kaldırır");
  assert.equal(st.online, false, "henüz giriş yok");
  const { token: tok } = await login(db, "online-personel@example.com", "sifre-online-123", "127.0.0.9");
  await currentUser(db, tok);
  assert.equal((await listStaff(db, "ph-1"))[0].online, true, "panel isteği çevrimiçi yapar");
  await db.transaction((tx) => tx.query("UPDATE users SET last_seen_at = now() - interval '6 minutes' WHERE id = $1", [uid]));
  assert.equal((await listStaff(db, "ph-1"))[0].online, false, "5 dakikadan eski görülme çevrimdışı");
  await currentUser(db, tok);
  await logout(db, tok);
  assert.equal((await listStaff(db, "ph-1"))[0].online, false, "çıkış çevrimiçi durumu kapatır");
});

test("staff access: owner creates a login with a one-time temporary password; existing accounts keep their own password", async () => {
  const { grantStaffAccess, resetStaffAccess, revokeStaffAccess } = await import("../src/lib/staff-access");
  const { updateStaff } = await import("../src/lib/workspace");
  await seedTenant(db, "sa-1", "Giriş Stüdyo");
  await seedTenant(db, "sa-2", "Diğer Stüdyo");
  await expectAppError(addStaff(db, "sa-1", { name: "Yanlış", phone: "12" }), 422, "validation");
  await addStaff(db, "sa-1", { name: "Caner Korkmaz", phone: "0532 418 90 22", email: "CANER@example.com" });
  await addStaff(db, "sa-1", { name: "Ortak Kişi" });
  const [caner, ortak] = await listStaff(db, "sa-1");
  assert.equal(caner.phone, "905324189022");
  assert.equal(caner.email, "caner@example.com");
  await expectAppError(grantStaffAccess(db, "sa-1", caner.id, "bozuk", "o"), 422, "validation");
  const g = await grantStaffAccess(db, "sa-1", caner.id, "caner-giris@example.com", "o");
  assert.equal(g.existing, false);
  assert.match(g.password ?? "", /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  const { token, userId } = await login(db, "caner-giris@example.com", g.password!, "127.0.1.1");
  assert.equal(await membershipRole(db, userId, "sa-1"), "staff");
  assert.equal((await currentUser(db, token))!.mustChangePassword, true, "geçici şifre değiştirilmeli");
  assert.equal((await listStaff(db, "sa-1"))[0].userId, userId);
  assert.equal((await listStaff(db, "sa-1"))[0].email, "caner@example.com", "dolu iletişim e-postası korunur");
  await expectAppError(grantStaffAccess(db, "sa-1", caner.id, "baska@example.com", "o"), 409, "already_linked");
  // Yeni geçici şifre: oturumlar kapanır, eski şifre çalışmaz
  const r = await resetStaffAccess(db, "sa-1", caner.id, "o");
  assert.notEqual(r.password, g.password);
  assert.equal(await currentUser(db, token), null, "açık oturum kapandı");
  await expectAppError(login(db, "caner-giris@example.com", g.password!, "127.0.1.1"), 401, "invalid_credentials");
  // Var olan hesap: şifresine dokunulmaz; başka işletmede de üyeyse şifre yenilenemez
  const other = await createUser(db, "ortak@example.com", "kendi-sifresi-123");
  await db.transaction((tx) => tx.query("INSERT INTO memberships (tenant_id, user_id, role) VALUES ('sa-2', $1, 'owner')", [other]));
  const e = await grantStaffAccess(db, "sa-1", ortak.id, "ortak@example.com", "o");
  assert.deepEqual([e.existing, e.password], [true, null]);
  await login(db, "ortak@example.com", "kendi-sifresi-123", "127.0.1.2");
  await expectAppError(resetStaffAccess(db, "sa-1", ortak.id, "o"), 409, "shared_account");
  // Erişimi kaldır: bağlantı ve personel üyeliği silinir; diğer işletmedeki sahiplik kalır
  await revokeStaffAccess(db, "sa-1", ortak.id, "o");
  assert.equal(await membershipRole(db, other, "sa-1"), null);
  assert.equal(await membershipRole(db, other, "sa-2"), "owner");
  assert.equal((await listStaff(db, "sa-1"))[1].userId, null);
  await updateStaff(db, "sa-1", caner.id, { name: "Caner Korkmaz", role: "Fotoğrafçı" });
  assert.equal((await listStaff(db, "sa-1"))[0].userId, userId, "düzenleme kaydı hesap bağlantısını koparmaz");
});

test("admin accounts: create/edit tenants and users with temporary passwords, memberships and audit", async () => {
  const ac = await import("../src/lib/admin-accounts");
  const { listAdminUsers } = await import("../src/lib/admin");
  const { listAdminAudit } = await import("../src/lib/admin-audit");
  const actor = { id: "acc-admin", email: "acc-admin@example.com" };
  const base = { name: "Yıldız Balo", sector: "dugun-salonu", city: "Bursa", district: "Nilüfer", ownerName: "Ayşe Kaya" };
  await expectAppError(ac.adminCreateTenant(db, actor, { ...base, district: "Kadıköy", ownerEmail: "acc-owner@example.com" }), 422, "validation");
  await expectAppError(ac.adminCreateTenant(db, actor, { ...base, ownerEmail: "bozuk" }), 422, "validation");
  const t1 = await ac.adminCreateTenant(db, actor, { ...base, ownerEmail: "Acc-Owner@example.com" });
  assert.equal(t1.existing, false);
  assert.ok(t1.password && t1.password.length >= 12);
  const s = await login(db, "acc-owner@example.com", t1.password!);
  assert.equal((await currentUser(db, s.token))?.mustChangePassword, true);
  assert.equal(await membershipRole(db, s.userId, t1.tenantId), "owner");
  // Var olan hesap: yeni işletmeye bağlanır, şifresi değişmez.
  const t2 = await ac.adminCreateTenant(db, actor, { ...base, name: "İkinci Şube", ownerEmail: "acc-owner@example.com", approvalStatus: "pending" });
  assert.equal(t2.existing, true);
  assert.equal(t2.password, null);
  await login(db, "acc-owner@example.com", t1.password!);
  assert.equal(await membershipRole(db, s.userId, t2.tenantId), "owner");

  await expectAppError(ac.adminUpdateTenant(db, actor, t1.tenantId, { ...base, city: "Ankara", district: "Nilüfer" }), 422, "validation");
  await ac.adminUpdateTenant(db, actor, t1.tenantId, { ...base, name: "Yıldız Balo Salonu", city: "Ankara", district: "Çankaya" });
  const tr = await getTenant(db, t1.tenantId);
  assert.equal(tr?.name, "Yıldız Balo Salonu");
  assert.equal(tr?.city, "Ankara");

  const u = await ac.adminCreateUser(db, actor, { email: "acc-staff@example.com", tenantId: t1.tenantId, role: "staff" });
  await expectAppError(ac.adminCreateUser(db, actor, { email: "acc-staff@example.com" }), 409, "email_taken");
  const us = await login(db, "acc-staff@example.com", u.password!);
  assert.equal(await membershipRole(db, us.userId, t1.tenantId), "staff");

  await ac.adminUpdateUser(db, actor, us.userId, { kind: "email", email: "acc-staff2@example.com" });
  await expectAppError(ac.adminUpdateUser(db, actor, us.userId, { kind: "email", email: "acc-owner@example.com" }), 409, "email_taken");
  const r = await ac.adminUpdateUser(db, actor, us.userId, { kind: "password" });
  assert.equal(await currentUser(db, us.token), null, "şifre sıfırlanınca oturum kapanır");
  await login(db, "acc-staff2@example.com", r.password!);

  await ac.adminUpdateUser(db, actor, us.userId, { kind: "addMembership", tenantId: t2.tenantId, role: "owner" });
  assert.equal(await membershipRole(db, us.userId, t2.tenantId), "owner");
  await ac.adminUpdateUser(db, actor, us.userId, { kind: "removeMembership", tenantId: t1.tenantId });
  assert.equal(await membershipRole(db, us.userId, t1.tenantId), null);
  // Tek sahip çıkarılamaz ya da ekip üyesine düşürülemez.
  await expectAppError(ac.adminUpdateUser(db, actor, s.userId, { kind: "removeMembership", tenantId: t1.tenantId }), 409, "last_owner");
  await expectAppError(ac.adminUpdateUser(db, actor, s.userId, { kind: "addMembership", tenantId: t1.tenantId, role: "staff" }), 409, "last_owner");
  await ac.adminUpdateUser(db, actor, s.userId, { kind: "removeMembership", tenantId: t2.tenantId }); // t2'de başka sahip var

  // Firmaya özel içerik: yalnız gönderilen alanlar değişir; geçersiz görsel reddedilir; listeleme açıklaması güncellenir.
  const { getBusinessProfile } = await import("../src/lib/business-profile");
  const content = async () => {
    const bp = (await getBusinessProfile(db, t1.tenantId))!;
    const d = await withTenant(db, t1.tenantId, (tx) => tx.query<{ description: string }>("SELECT description FROM tenant_profiles"));
    return { description: d.rows[0]?.description, phone: bp.phone, address: bp.address, cover: bp.cover };
  };
  const png = "data:image/png;base64,iVBORw0KGgo=";
  await expectAppError(ac.adminUpdateTenantContent(db, actor, t1.tenantId, { cover: "https://kotu.example/a.jpg" }), 422, "validation");
  await expectAppError(ac.adminUpdateTenantContent(db, actor, t1.tenantId, { description: "x".repeat(2001) }), 422, "validation");
  await expectAppError(ac.adminUpdateTenantContent(db, actor, "yok-boyle-firma", { phone: "1" }), 404, "not_found");
  await ac.adminUpdateTenantContent(db, actor, t1.tenantId, { description: "Bahçeli salon.", phone: "0224 000 00 00", cover: png });
  let pg = await content();
  assert.equal(pg.description, "Bahçeli salon.");
  assert.equal(pg.phone, "0224 000 00 00");
  assert.equal(pg.cover, png);
  await ac.adminUpdateTenantContent(db, actor, t1.tenantId, { address: "Çarşı Cad. 1", cover: null });
  pg = await content();
  assert.equal(pg.description, "Bahçeli salon.", "gönderilmeyen alan korunur");
  assert.equal(pg.address, "Çarşı Cad. 1");
  assert.equal(pg.cover, null);
  const lst = await db.transaction((tx) => tx.query<{ description: string }>("SELECT description FROM booking_listings WHERE tenant_id = $1", [t1.tenantId]));
  if (lst.rows.length) assert.equal(lst.rows[0].description, "Bahçeli salon.");

  const listed = (await listAdminUsers(db)).find((x) => x.id === us.userId)!;
  assert.deepEqual(listed.memberships.map((m) => [m.tenantId, m.role]), [[t2.tenantId, "owner"]]);
  const log = await listAdminAudit(db, {});
  for (const a of ["tenant.create", "tenant.update", "tenant.content", "user.create", "user.email", "user.password_reset", "user.membership"]) assert.ok(log.some((x) => x.action === a), a);
});

test("home layout: sections, texts and images are validated; uploaded site images are type-checked", async () => {
  const hl = await import("../src/lib/home-layout");
  const { saveSiteSetting, getSiteSettings } = await import("../src/lib/site");
  const si = await import("../src/lib/site-images");
  const actor = { id: "hl-admin", email: "hl@example.com" };
  const bad: string[] = [];
  const l = hl.sanitizeLayout({ sections: [{ id: "cta", hidden: false }, { id: "hero", hidden: true }], texts: { "cats.title": "  Ne  *arıyorsunuz?* " }, images: { "hero.bg": "/randevu/fotografci-kapak.jpg" } }, bad);
  assert.deepEqual(bad, []);
  assert.deepEqual(l.sections.map((s) => s.id), ["cta", "hero", "cats", "vendors", "planner", "stats"], "eksik bölümler sona eklenir");
  assert.equal(l.sections[1].hidden, true);
  assert.equal(l.texts["cats.title"], "Ne *arıyorsunuz?*");
  for (const raw of [
    { sections: [{ id: "x" }] }, { sections: [{ id: "hero" }, { id: "hero" }] },
    { sections: [], texts: { "bilinmeyen.alan": "a" } }, { sections: [], texts: { "cta.a.title": "x".repeat(121) } },
    { sections: [], images: { "hero.bg": "https://kotu.example/a.jpg" } }, { sections: [], images: { "hero.bg": "javascript:alert(1)" } },
    { sections: [], images: { "cat.yok": "/randevu/a.jpg" } },
  ]) { const b: string[] = []; hl.sanitizeLayout(raw, b); assert.ok(b.length > 0, JSON.stringify(raw)); }
  assert.deepEqual(hl.richParts("Ne *arıyorsunuz?*"), [{ em: false, text: "Ne " }, { em: true, text: "arıyorsunuz?" }]);
  await expectAppError(saveSiteSetting(db, "homeLayout", { sections: [], texts: { "x.y": "a" } }, actor), 422, "validation");
  await saveSiteSetting(db, "homeLayout", l, actor);
  assert.equal((await getSiteSettings(db)).homeLayout.sections[0].id, "cta");

  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c00000000049454e44ae426082", "hex");
  const up = await si.saveSiteImage(db, actor, { image: `data:image/png;base64,${png.toString("base64")}` });
  assert.match(up.url, /^\/api\/site-image\/[0-9a-f-]{36}$/);
  assert.ok(hl.IMAGE_SRC.test(up.url));
  const got = await si.getSiteImage(db, up.id);
  assert.equal(got?.mime, "image/png");
  assert.ok(got?.data.equals(png));
  // Türü taklit eden içerik ve bozuk veri reddedilir.
  await expectAppError(si.saveSiteImage(db, actor, { image: `data:image/jpeg;base64,${png.toString("base64")}` }), 422, "validation");
  await expectAppError(si.saveSiteImage(db, actor, { image: "data:image/svg+xml;base64,PHN2Zy8+" }), 422, "validation");
  assert.equal(await si.getSiteImage(db, "../../etc"), null);
  await saveSiteSetting(db, "homeLayout", hl.DEFAULT_LAYOUT, actor);
});

test("profile layout: one template for all business pages; only known sections and fixed texts, no images", async () => {
  const hl = await import("../src/lib/home-layout");
  const bad: string[] = [];
  const l = hl.sanitizeProfileLayout({ sections: [{ id: "gallery", hidden: false }, { id: "about", hidden: true }], texts: { "pf.services": "Paketlerimiz", "pf.directions": "" } }, bad);
  assert.deepEqual(bad, []);
  assert.deepEqual(l.sections.map((s) => s.id), ["gallery", "about", "team", "services", "reviews", "amenities", "hours", "location"]);
  assert.deepEqual(l.texts, { "pf.services": "Paketlerimiz" }, "boş metin varsayılana döner");
  for (const raw of [{ sections: [{ id: "hero" }] }, { sections: [], texts: { "hero.title": "x" } }, { sections: [], images: { "hero.bg": "/randevu/a.jpg" } }]) {
    const b: string[] = []; hl.sanitizeProfileLayout(raw, b); assert.ok(b.length > 0, JSON.stringify(raw));
  }
});

test("instagram: handle, @handle and profile URL are accepted and stored as the bare handle; others rejected", async () => {
  const bp = await import("../src/lib/business-profile");
  for (const [raw, want] of [["atelierfineart.ist", "atelierfineart.ist"], ["@Atelier_1", "Atelier_1"], ["https://www.instagram.com/atelier.ist/", "atelier.ist"], ["instagram.com/atelier?igsh=x", "atelier"], ["", ""]] as const) assert.equal(bp.parseInstagram(raw), want, raw);
  for (const raw of ["kötü ad", "https://kotu.example/a", "a".repeat(31), 5]) assert.equal(bp.parseInstagram(raw), null, String(raw));
  const own = await signup(db, { email: "ig-owner@test.com", password: "Guclu-Parola-1", tenantName: "Instagram Stüdyo", city: "Ankara", district: "Çankaya", ownerName: "Ayşe Yılmaz", sector: "fotografci" });
  const tenant = { id: own.tenantId };
  await expectAppError(bp.saveBusinessProfile(db, tenant.id, { instagram: "javascript:alert(1)" }), 422, "validation");
  await bp.saveBusinessProfile(db, tenant.id, { instagram: "https://instagram.com/ig.studyo" });
  assert.equal((await bp.getBusinessProfile(db, tenant.id))?.instagram, "ig.studyo");
  await bp.saveBusinessProfile(db, tenant.id, { phone: "0532 000 00 00" });
  assert.equal((await bp.getBusinessProfile(db, tenant.id))?.instagram, "ig.studyo", "gönderilmezse korunur");
});

async function main() {
  await setup();
  let failed = 0;
  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failed++;
      if (process.env.TEST_STACK) console.log((err as Error).stack);
      console.log(`  ✗ ${name}\n    ${(err as Error).message.split("\n").slice(0, 4).join("\n    ")}`);
    }
  }
  await pg.close();
  console.log(`\n${tests.length - failed}/${tests.length} test geçti`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
