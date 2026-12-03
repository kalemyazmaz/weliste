import { randomUUID } from "node:crypto";
import { Db, Queryable, withTenant } from "./db";
import { AppError } from "./errors";
import { audit } from "./service";
import { nextReceiptNo } from "./ledger";
import { parsePayment } from "./appointments";
import {
  count, depositLabel, linkSessionCustomer, money, phone, requireVenueModule, resolveHall, syncDeposit, validDate, SLOTS, type Slot,
} from "./venue";
import {
  computeQuote, isEventType, isSeating, isStage, type ItemMode, type PaymentOption, type Quote, type Stage,
} from "./venue-quote";

// Düğün salonu rezervasyon ve sözleşmesi: paket, menü (ikame / ekleme), özel kalemler, indirim, ödeme seçeneği ve tahsilat.
// Fiyat sunucuda hesaplanır (venue-quote.ts); istemcinin gönderdiği toplam dikkate alınmaz.

export interface VenueSettings { pesinPct: number; depositPct: number }
export interface MenuItem { id: string; category: string; name: string; extraPpTl: number; active: boolean }
export interface VenuePackage { id: string; name: string; hallFeeTl: number; ppPriceTl: number; description: string; active: boolean; itemIds: string[] }
export interface ReservationItem { itemId: string | null; category: string; name: string; mode: ItemMode; replacesItemId: string | null; replacesName: string; extraPpTl: number }
export interface ReservationPayment { id: string; at: string; amountTl: number; method: string; category: string; receiptNo: string | null }
export interface Reservation {
  id: string; hallId: string | null; hallName: string; date: string; slot: Slot; stage: Stage; status: "aktif" | "iptal"; contractNo: string | null;
  eventType: string; seating: string; coupleName: string; phone: string; customerPhone: string | null; guestCount: number | null; note: string;
  packageId: string | null; packageName: string; hallFeeTl: number; ppPriceTl: number; discountTl: number; paymentOption: PaymentOption;
  items: ReservationItem[]; extras: Array<{ name: string; amountTl: number }>;
  quote: Quote; priceTl: number; depositTl: number; paidTl: number; balanceTl: number; payments: ReservationPayment[]; createdAt: string; startTime: string; endTime: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function gate(db: Db, tenantId: string) { await requireVenueModule(db, tenantId, "venue_calendar"); }

// ---------- Ayarlar ----------
async function readSettings(tx: Queryable): Promise<VenueSettings> {
  const r = await tx.query<{ p: string; d: string }>("SELECT pesin_pct::text AS p, deposit_pct::text AS d FROM venue_settings LIMIT 1");
  return r.rows[0] ? { pesinPct: Number(r.rows[0].p), depositPct: Number(r.rows[0].d) } : { pesinPct: 10, depositPct: 30 };
}
export async function getVenueSettings(db: Db, tenantId: string): Promise<VenueSettings> {
  await gate(db, tenantId);
  return withTenant(db, tenantId, readSettings);
}
export async function saveVenueSettings(db: Db, tenantId: string, raw: unknown, actor?: string): Promise<VenueSettings> {
  await gate(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  const p = Number(b.pesinPct), d = Number(b.depositPct);
  const bad: string[] = [];
  if (!Number.isFinite(p) || p < 0 || p > 50) bad.push("pesinPct");
  if (!Number.isFinite(d) || d < 0 || d > 100) bad.push("depositPct");
  if (bad.length) throw new AppError(422, "validation", bad);
  return withTenant(db, tenantId, async (tx) => {
    await tx.query(
      "INSERT INTO venue_settings (tenant_id, pesin_pct, deposit_pct) VALUES ($1, $2, $3) ON CONFLICT (tenant_id) DO UPDATE SET pesin_pct = EXCLUDED.pesin_pct, deposit_pct = EXCLUDED.deposit_pct",
      [tenantId, r2(p), r2(d)],
    );
    await audit(tx, tenantId, actor, "venue.settings", tenantId, { pesinPct: p, depositPct: d });
    return { pesinPct: r2(p), depositPct: r2(d) };
  });
}

// ---------- Menü kalemleri ----------
export async function listMenuItems(db: Db, tenantId: string): Promise<MenuItem[]> {
  await gate(db, tenantId);
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<Record<string, unknown>>("SELECT id, category, name, extra_pp_tl::float8 AS x, active FROM venue_menu_items ORDER BY category, name");
    return r.rows.map((x) => ({ id: String(x.id), category: String(x.category), name: String(x.name), extraPpTl: Number(x.x), active: Boolean(x.active) }));
  });
}
export async function saveMenuItem(db: Db, tenantId: string, id: string | null, raw: unknown, actor?: string): Promise<string> {
  await gate(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  const category = str(b.category, 60), name = str(b.name, 120);
  const extra = money(b.extraPpTl, 0);
  const bad: string[] = [];
  if ((id === null || "category" in b) && category.length < 1) bad.push("category");
  if ((id === null || "name" in b) && name.length < 1) bad.push("name");
  if (extra === null) bad.push("extraPpTl");
  if (bad.length) throw new AppError(422, "validation", bad);
  return withTenant(db, tenantId, async (tx) => {
    if (id === null) {
      const newId = randomUUID();
      await tx.query("INSERT INTO venue_menu_items (id, tenant_id, category, name, extra_pp_tl) VALUES ($1, $2, $3, $4, $5)", [newId, tenantId, category, name, extra]);
      await audit(tx, tenantId, actor, "venue.menu.create", newId, { name });
      return newId;
    }
    const r = await tx.query(
      `UPDATE venue_menu_items SET category = CASE WHEN $2 THEN $3 ELSE category END, name = CASE WHEN $4 THEN $5 ELSE name END,
         extra_pp_tl = CASE WHEN $6 THEN $7 ELSE extra_pp_tl END, active = COALESCE($8, active) WHERE id = $1 RETURNING id`,
      [id, "category" in b, category, "name" in b, name, "extraPpTl" in b, extra, typeof b.active === "boolean" ? b.active : null],
    );
    if (!r.rows.length) throw new AppError(404, "not_found");
    await audit(tx, tenantId, actor, "venue.menu.update", id, {});
    return id;
  });
}
export async function deleteMenuItem(db: Db, tenantId: string, id: string, actor?: string): Promise<void> {
  await gate(db, tenantId);
  await withTenant(db, tenantId, async (tx) => {
    // Rezervasyonlardaki kalem adı ve fiyatı kayıtta kopyalı durur; yalnızca katalogdan kalkar.
    const r = await tx.query("DELETE FROM venue_menu_items WHERE id = $1 RETURNING id", [id]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    await audit(tx, tenantId, actor, "venue.menu.delete", id, {});
  });
}

// ---------- Paketler ----------
export async function listPackages(db: Db, tenantId: string): Promise<VenuePackage[]> {
  await gate(db, tenantId);
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<Record<string, unknown>>("SELECT id, name, hall_fee_tl::float8 AS h, pp_price_tl::float8 AS p, description, active FROM venue_packages ORDER BY active DESC, created_at");
    const it = await tx.query<{ package_id: string; item_id: string }>("SELECT package_id, item_id FROM venue_package_items");
    return r.rows.map((x) => ({
      id: String(x.id), name: String(x.name), hallFeeTl: Number(x.h), ppPriceTl: Number(x.p), description: String(x.description), active: Boolean(x.active),
      itemIds: it.rows.filter((i) => i.package_id === x.id).map((i) => i.item_id),
    }));
  });
}
export async function savePackage(db: Db, tenantId: string, id: string | null, raw: unknown, actor?: string): Promise<string> {
  await gate(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  const name = str(b.name, 120), description = str(b.description, 500);
  const hall = money(b.hallFeeTl, 0), pp = money(b.ppPriceTl, 0);
  const itemIds = Array.isArray(b.itemIds) ? [...new Set(b.itemIds.filter((x): x is string => typeof x === "string"))] : null;
  const bad: string[] = [];
  if ((id === null || "name" in b) && name.length < 2) bad.push("name");
  if (hall === null) bad.push("hallFeeTl");
  if (pp === null) bad.push("ppPriceTl");
  if (itemIds && itemIds.length > 100) bad.push("itemIds");
  if (bad.length) throw new AppError(422, "validation", bad);
  return withTenant(db, tenantId, async (tx) => {
    let pid = id;
    if (pid === null) {
      pid = randomUUID();
      await tx.query("INSERT INTO venue_packages (id, tenant_id, name, hall_fee_tl, pp_price_tl, description) VALUES ($1, $2, $3, $4, $5, $6)", [pid, tenantId, name, hall, pp, description]);
    } else {
      const r = await tx.query(
        `UPDATE venue_packages SET name = CASE WHEN $2 THEN $3 ELSE name END, hall_fee_tl = CASE WHEN $4 THEN $5 ELSE hall_fee_tl END,
           pp_price_tl = CASE WHEN $6 THEN $7 ELSE pp_price_tl END, description = CASE WHEN $8 THEN $9 ELSE description END,
           active = COALESCE($10, active) WHERE id = $1 RETURNING id`,
        [pid, "name" in b, name, "hallFeeTl" in b, hall, "ppPriceTl" in b, pp, "description" in b, description, typeof b.active === "boolean" ? b.active : null],
      );
      if (!r.rows.length) throw new AppError(404, "not_found");
    }
    if (itemIds) {
      if (itemIds.length) {
        const ok = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM venue_menu_items WHERE id = ANY($1)", [itemIds]);
        if (ok.rows[0].n !== itemIds.length) throw new AppError(422, "validation", ["itemIds"]);
      }
      await tx.query("DELETE FROM venue_package_items WHERE package_id = $1", [pid]);
      for (const iid of itemIds) await tx.query("INSERT INTO venue_package_items (tenant_id, package_id, item_id) VALUES ($1, $2, $3)", [tenantId, pid, iid]);
    }
    await audit(tx, tenantId, actor, id === null ? "venue.package.create" : "venue.package.update", pid, { name: name || undefined });
    return pid;
  });
}
export async function deletePackage(db: Db, tenantId: string, id: string, actor?: string): Promise<void> {
  await gate(db, tenantId);
  await withTenant(db, tenantId, async (tx) => {
    const r = await tx.query("DELETE FROM venue_packages WHERE id = $1 RETURNING id", [id]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    await audit(tx, tenantId, actor, "venue.package.delete", id, {});
  });
}

// ---------- Rezervasyon ----------
export async function nextContractNo(tx: Queryable, tenantId: string): Promise<string> {
  await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`venue-contract:${tenantId}`]);
  const year = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric" }).format(new Date());
  const r = await tx.query<{ n: number }>(
    "SELECT COALESCE(max(substring(contract_no FROM '^[0-9]{4}-([0-9]+)$')::int), 0)::int AS n FROM venue_sessions WHERE contract_no LIKE $1",
    [`${year}-%`],
  );
  return `${year}-${String(r.rows[0].n + 1).padStart(3, "0")}`;
}

export async function readReservation(tx: Queryable, id: string): Promise<Reservation | null> {
  const r = await tx.query<Record<string, unknown>>(
    `SELECT s.*, s.session_date::text AS d, s.created_at::text AS c, h.name AS hall_name,
            s.price_tl::float8 AS price, s.deposit_tl::float8 AS deposit, s.hall_fee_tl::float8 AS hall_fee, s.pp_price_tl::float8 AS pp,
            s.discount_tl::float8 AS discount
     FROM venue_sessions s LEFT JOIN venue_halls h ON h.id = s.hall_id WHERE s.id = $1`, [id]);
  const x = r.rows[0];
  if (!x) return null;
  const items = await tx.query<Record<string, unknown>>("SELECT item_id, category, name, mode, replaces_item_id, replaces_name, extra_pp_tl::float8 AS x FROM venue_session_items WHERE session_id = $1 ORDER BY category, name", [id]);
  const extras = await tx.query<Record<string, unknown>>("SELECT name, amount_tl::float8 AS a FROM venue_session_extras WHERE session_id = $1 ORDER BY name", [id]);
  const pays = await tx.query<Record<string, unknown>>(
    "SELECT id, occurred_at, amount_tl::float8 AS a, method, category, receipt_no FROM ledger_entries WHERE venue_session_id = $1 AND kind = 'gelir' ORDER BY occurred_at", [id]);
  const settings = await readSettings(tx);
  const its: ReservationItem[] = items.rows.map((i) => ({ itemId: i.item_id ? String(i.item_id) : null, category: String(i.category), name: String(i.name), mode: i.mode as ItemMode, replacesItemId: i.replaces_item_id ? String(i.replaces_item_id) : null, replacesName: String(i.replaces_name), extraPpTl: Number(i.x) }));
  const exs = extras.rows.map((e) => ({ name: String(e.name), amountTl: Number(e.a) }));
  const payments: ReservationPayment[] = pays.rows.map((p) => ({ id: String(p.id), at: new Date(p.occurred_at as string).toISOString(), amountTl: Number(p.a), method: String(p.method), category: String(p.category), receiptNo: p.receipt_no ? String(p.receipt_no) : null }));
  const paidTl = r2(payments.reduce((a, p) => a + p.amountTl, 0));
  const priced = Boolean(x.priced);
  const quote = priced
    ? computeQuote({ hallFeeTl: Number(x.hall_fee), ppPriceTl: Number(x.pp), guests: Number(x.guest_count ?? 0), items: its, extras: exs, discountTl: Number(x.discount), paymentOption: x.payment_option as PaymentOption, pesinPct: settings.pesinPct, depositPct: settings.depositPct })
    : { menuTl: 0, menuExtraTl: 0, extrasTl: 0, listTl: Number(x.price), discountTl: 0, pesinDiscountTl: 0, totalTl: Number(x.price), depositTl: Number(x.deposit) };
  // Kayıtlı fiyat (sözleşme anındaki hesap) esastır; ayar sonradan değişse de toplam değişmez.
  if (priced) { quote.pesinDiscountTl = Number(x.pesin_discount_tl); quote.totalTl = Number(x.price); }
  const priceTl = Number(x.price);
  return {
    id: String(x.id), hallId: x.hall_id ? String(x.hall_id) : null, hallName: x.hall_name ? String(x.hall_name) : "", date: String(x.d), slot: x.slot as Slot,
    stage: x.stage as Stage, status: x.status as "aktif" | "iptal", contractNo: x.contract_no ? String(x.contract_no) : null,
    eventType: String(x.event_type), seating: String(x.seating), coupleName: String(x.couple_name), phone: String(x.phone),
    customerPhone: x.customer_phone ? String(x.customer_phone) : null, guestCount: x.guest_count === null ? null : Number(x.guest_count), note: String(x.note),
    packageId: x.package_id ? String(x.package_id) : null, packageName: String(x.package_name), hallFeeTl: Number(x.hall_fee), ppPriceTl: Number(x.pp),
    discountTl: Number(x.discount), paymentOption: x.payment_option as PaymentOption, items: its, extras: exs, quote, priceTl,
    depositTl: Number(x.deposit), paidTl, balanceTl: r2(Math.max(0, priceTl - paidTl)), payments, createdAt: String(x.c),
    startTime: x.start_time ? String(x.start_time).slice(0, 5) : "", endTime: x.end_time ? String(x.end_time).slice(0, 5) : "",
  };
}

export async function getReservation(db: Db, tenantId: string, id: string): Promise<Reservation> {
  await gate(db, tenantId);
  const res = await withTenant(db, tenantId, (tx) => readReservation(tx, id));
  if (!res) throw new AppError(404, "not_found");
  return res;
}

export async function listCustomerReservations(db: Db, tenantId: string, customerPhone: string): Promise<Reservation[]> {
  return withTenant(db, tenantId, async (tx) => {
    const ids = await tx.query<{ id: string }>("SELECT id FROM venue_sessions WHERE customer_phone = $1 ORDER BY session_date DESC LIMIT 20", [customerPhone]);
    const out: Reservation[] = [];
    for (const r of ids.rows) { const x = await readReservation(tx, r.id); if (x) out.push(x); }
    return out;
  });
}

// Yeni rezervasyon (id null) ya da güncelleme. Menü ve özel kalemler her kayıtta baştan yazılır.
export async function saveReservation(db: Db, tenantId: string, id: string | null, raw: unknown, actor?: string): Promise<string> {
  await gate(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad: string[] = [];
  const date = validDate(b.date);
  const slot = typeof b.slot === "string" && (SLOTS as string[]).includes(b.slot) ? (b.slot as Slot) : null;
  if (id === null && !date) bad.push("date");
  if (id === null && !slot) bad.push("slot");
  const stage: Stage = isStage(b.stage) ? b.stage : "teklif";
  if (b.stage !== undefined && !isStage(b.stage)) bad.push("stage");
  const eventType = b.eventType === undefined ? "dugun" : isEventType(b.eventType) ? b.eventType : (bad.push("eventType"), "dugun");
  const seating = b.seating === undefined ? "" : isSeating(b.seating) ? b.seating : (bad.push("seating"), "");
  const coupleName = str(b.coupleName, 120);
  if (coupleName.length < 2) bad.push("coupleName");
  const ph = phone(b.phone);
  if (ph === null) bad.push("phone");
  const guests = count(b.guestCount);
  if (guests === undefined) bad.push("guestCount");
  const note = str(b.note, 1000);
  // Etkinlik saatleri (isteğe bağlı, SS:DD); boşsa sözleşmede ayardaki seans saatleri kullanılır.
  const tm = (v: unknown) => (v === undefined || v === null || v === "" ? null : typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : undefined);
  const startTime = tm(b.startTime), endTime = tm(b.endTime);
  if (startTime === undefined) bad.push("startTime");
  if (endTime === undefined) bad.push("endTime");
  const discount = money(b.discountTl, 0);
  if (discount === null) bad.push("discountTl");
  const deposit = money(b.depositTl, 0);
  if (deposit === null) bad.push("depositTl");
  const paymentOption: PaymentOption = b.paymentOption === "pesin" ? "pesin" : "kaporali";
  const packageId = typeof b.packageId === "string" && b.packageId ? b.packageId : null;
  const hallFeeIn = b.hallFeeTl === undefined || b.hallFeeTl === null || b.hallFeeTl === "" ? undefined : money(b.hallFeeTl);
  const ppIn = b.ppPriceTl === undefined || b.ppPriceTl === null || b.ppPriceTl === "" ? undefined : money(b.ppPriceTl);
  if (hallFeeIn === null) bad.push("hallFeeTl");
  if (ppIn === null) bad.push("ppPriceTl");
  const rawItems = Array.isArray(b.items) ? b.items : [];
  const rawExtras = Array.isArray(b.extras) ? b.extras : [];
  if (rawItems.length > 100) bad.push("items");
  if (rawExtras.length > 30) bad.push("extras");
  const extras = rawExtras.slice(0, 30).map((e) => {
    const x = (e ?? {}) as Record<string, unknown>;
    const name = str(x.name, 120), amountTl = money(x.amountTl);
    if (name.length < 1 || amountTl === null) bad.push("extras");
    return { name, amountTl: amountTl ?? 0 };
  });
  const reqItems = rawItems.slice(0, 100).map((it) => {
    const x = (it ?? {}) as Record<string, unknown>;
    const mode = x.mode === "paket" || x.mode === "ikame" || x.mode === "ekleme" ? (x.mode as ItemMode) : null;
    const itemId = typeof x.itemId === "string" ? x.itemId : "";
    const replacesItemId = typeof x.replacesItemId === "string" ? x.replacesItemId : "";
    if (!mode || !itemId || (mode === "ikame" && !replacesItemId)) bad.push("items");
    return { mode: mode ?? "paket", itemId, replacesItemId };
  });
  if (stage === "teklif" && (deposit ?? 0) > 0) bad.push("depositTl"); // teklife kapora alınmaz
  if (bad.length) throw new AppError(422, "validation", [...new Set(bad)]);

  const newId = id ?? randomUUID();
  try {
    await withTenant(db, tenantId, async (tx) => {
      const settings = await readSettings(tx);
      let pkg: { name: string; hall: number; pp: number; itemIds: string[] } | null = null;
      if (packageId) {
        const p = await tx.query<Record<string, unknown>>("SELECT name, hall_fee_tl::float8 AS h, pp_price_tl::float8 AS p FROM venue_packages WHERE id = $1", [packageId]);
        if (!p.rows[0]) throw new AppError(422, "validation", ["packageId"]);
        const pi = await tx.query<{ item_id: string }>("SELECT item_id FROM venue_package_items WHERE package_id = $1", [packageId]);
        pkg = { name: String(p.rows[0].name), hall: Number(p.rows[0].h), pp: Number(p.rows[0].p), itemIds: pi.rows.map((r) => r.item_id) };
      }
      // Menü kalemleri katalogdan okunur (ad ve fiyat kopyalanır). Paket ve ikame yalnızca paketteki kalemler için geçerli.
      const ids = [...new Set(reqItems.flatMap((i) => [i.itemId, i.replacesItemId]).filter(Boolean))];
      const cat = ids.length ? (await tx.query<Record<string, unknown>>("SELECT id, category, name, extra_pp_tl::float8 AS x FROM venue_menu_items WHERE id = ANY($1)", [ids])).rows : [];
      const byId = new Map(cat.map((c) => [String(c.id), c]));
      const items: ReservationItem[] = [];
      const seen = new Set<string>();
      for (const i of reqItems) {
        const c = byId.get(i.itemId);
        if (!c || seen.has(`${i.mode}:${i.itemId}:${i.replacesItemId}`)) throw new AppError(422, "validation", ["items"]);
        seen.add(`${i.mode}:${i.itemId}:${i.replacesItemId}`);
        if ((i.mode === "paket" && !pkg?.itemIds.includes(i.itemId)) || (i.mode === "ikame" && (!pkg?.itemIds.includes(i.replacesItemId) || !byId.get(i.replacesItemId)))) {
          throw new AppError(422, "validation", ["items"]);
        }
        items.push({
          itemId: i.itemId, category: String(c.category), name: String(c.name), mode: i.mode,
          replacesItemId: i.mode === "ikame" ? i.replacesItemId : null, replacesName: i.mode === "ikame" ? String(byId.get(i.replacesItemId)!.name) : "", extraPpTl: i.mode === "ekleme" ? Number(c.x) : 0,
        });
      }
      const hallFee = hallFeeIn ?? pkg?.hall ?? 0;
      const pp = ppIn ?? pkg?.pp ?? 0;
      const q = computeQuote({ hallFeeTl: hallFee, ppPriceTl: pp, guests: guests ?? 0, items, extras, discountTl: discount!, paymentOption, pesinPct: settings.pesinPct, depositPct: settings.depositPct });
      if (deposit! > q.totalTl + 0.001) throw new AppError(422, "validation", ["depositTl"]);

      if (id === null) {
        const hallId = await resolveHall(tx, tenantId, b.hallId);
        await tx.query(
          `INSERT INTO venue_sessions (id, tenant_id, hall_id, session_date, slot, couple_name, phone, guest_count, price_tl, deposit_tl, note, stage, event_type, seating,
             package_id, package_name, hall_fee_tl, pp_price_tl, extras_tl, list_tl, discount_tl, payment_option, pesin_discount_tl, priced, contract_no, start_time, end_time)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,true,$24,$25,$26)`,
          [newId, tenantId, hallId, date, slot, coupleName, ph, guests ?? null, q.totalTl, deposit, note, stage, eventType, seating,
            packageId, pkg?.name ?? "", hallFee, pp, r2(q.menuExtraTl + q.extrasTl), q.listTl, q.discountTl, paymentOption, q.pesinDiscountTl, await nextContractNo(tx, tenantId), startTime, endTime],
        );
      } else {
        const cur = await tx.query<{ status: string; contract_no: string | null; paid: string }>(
          "SELECT status, contract_no, COALESCE((SELECT sum(amount_tl) FROM ledger_entries l WHERE l.venue_session_id = s.id AND l.kind = 'gelir' AND l.category <> 'Kapora'), 0)::text AS paid FROM venue_sessions s WHERE id = $1 FOR UPDATE", [id]);
        if (!cur.rows[0]) throw new AppError(404, "not_found");
        if (cur.rows[0].status === "iptal") throw new AppError(409, "cancelled");
        // Kapora dışında alınan ödemeler + kapora toplamı sözleşme tutarını aşamaz.
        if (Number(cur.rows[0].paid) + deposit! > q.totalTl + 0.001) throw new AppError(422, "validation", ["totalTl"]);
        await tx.query(
          `UPDATE venue_sessions SET couple_name = $2, phone = $3, guest_count = $4, price_tl = $5, deposit_tl = $6, note = $7, stage = $8, event_type = $9, seating = $10,
             package_id = $11, package_name = $12, hall_fee_tl = $13, pp_price_tl = $14, extras_tl = $15, list_tl = $16, discount_tl = $17, payment_option = $18,
             pesin_discount_tl = $19, priced = true, contract_no = COALESCE(contract_no, $20), start_time = $21, end_time = $22, updated_at = now()
           WHERE id = $1`,
          [id, coupleName, ph, guests ?? null, q.totalTl, deposit, note, stage, eventType, seating, packageId, pkg?.name ?? "", hallFee, pp,
            r2(q.menuExtraTl + q.extrasTl), q.listTl, q.discountTl, paymentOption, q.pesinDiscountTl, cur.rows[0].contract_no ? null : await nextContractNo(tx, tenantId), startTime, endTime],
        );
        await tx.query("DELETE FROM venue_session_items WHERE session_id = $1", [id]);
        await tx.query("DELETE FROM venue_session_extras WHERE session_id = $1", [id]);
      }
      for (const it of items) {
        await tx.query(
          "INSERT INTO venue_session_items (id, tenant_id, session_id, item_id, category, name, mode, replaces_item_id, replaces_name, extra_pp_tl) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
          [randomUUID(), tenantId, newId, it.itemId, it.category, it.name, it.mode, it.replacesItemId, it.replacesName, it.extraPpTl],
        );
      }
      for (const e of extras) await tx.query("INSERT INTO venue_session_extras (id, tenant_id, session_id, name, amount_tl) VALUES ($1,$2,$3,$4,$5)", [randomUUID(), tenantId, newId, e.name, e.amountTl]);
      const d = await depositLabel(tx, newId);
      await syncDeposit(tx, tenantId, newId, d.deposit, d.label);
      await linkSessionCustomer(tx, tenantId, newId);
      await audit(tx, tenantId, actor, id === null ? "venue.reservation.create" : "venue.reservation.update", newId, { stage, totalTl: q.totalTl });
    });
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new AppError(409, "slot_taken");
    throw err;
  }
  return newId;
}

// Aşama değişimi ve iptal. Teklif dışındaki aşamalar tarihi kilitler (çakışmada 409).
export async function setReservationStage(db: Db, tenantId: string, id: string, raw: unknown, actor?: string): Promise<void> {
  await gate(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  const stage = b.stage === undefined ? null : isStage(b.stage) ? b.stage : undefined;
  const status = b.status === undefined ? null : b.status === "iptal" || b.status === "aktif" ? b.status : undefined;
  if (stage === undefined || status === undefined || (stage === null && status === null)) throw new AppError(422, "validation", ["stage"]);
  try {
    await withTenant(db, tenantId, async (tx) => {
      if (stage === "teklif") {
        const paid = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM ledger_entries WHERE venue_session_id = $1 AND kind = 'gelir'", [id]);
        if (paid.rows[0].n > 0) throw new AppError(409, "has_payments");
      }
      const r = await tx.query("UPDATE venue_sessions SET stage = COALESCE($2, stage), status = COALESCE($3, status), updated_at = now() WHERE id = $1 RETURNING id", [id, stage, status]);
      if (!r.rows.length) throw new AppError(404, "not_found");
      await linkSessionCustomer(tx, tenantId, id);
      await audit(tx, tenantId, actor, "venue.reservation.stage", id, { stage, status });
    });
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new AppError(409, "slot_taken");
    throw err;
  }
}

// Tahsilat: kasa defterine "Salon ödemesi" geliri, müşteriye ve rezervasyona bağlı. Kalan bakiyeyi aşamaz; teklif ve iptalde alınmaz.
export async function addReservationPayment(db: Db, tenantId: string, id: string, raw: unknown, actor?: string): Promise<{ balanceTl: number }> {
  await gate(db, tenantId);
  const p = parsePayment(raw, "payment");
  if (!p) throw new AppError(422, "validation", ["payment.amountTl"]);
  return withTenant(db, tenantId, async (tx) => {
    const res = await readReservation(tx, id);
    if (!res) throw new AppError(404, "not_found");
    if (res.status === "iptal" || res.stage === "teklif") throw new AppError(409, "not_bookable");
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`venue-pay:${id}`]);
    if (p.amountTl > res.balanceTl + 0.001) throw new AppError(422, "validation", ["payment.amountTl"]);
    const receipt = await nextReceiptNo(tx, tenantId);
    await tx.query(
      `INSERT INTO ledger_entries (id, tenant_id, kind, category, description, amount_tl, method, customer_phone, venue_session_id, receipt_no)
       VALUES ($1, $2, 'gelir', 'Salon ödemesi', $3, $4, $5, $6, $7, $8)`,
      [randomUUID(), tenantId, `Salon ödemesi · ${res.coupleName} · ${res.contractNo ?? res.date}`.slice(0, 300), p.amountTl, p.method, res.customerPhone, id, receipt],
    );
    await audit(tx, tenantId, actor, "venue.reservation.payment", id, { amountTl: p.amountTl, method: p.method });
    return { balanceTl: r2(res.balanceTl - p.amountTl) };
  });
}
