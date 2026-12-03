import { randomUUID } from "node:crypto";
import { Db, Queryable, withTenant } from "./db";
import { AppError } from "./errors";
import { audit, normalizePhone } from "./service";
import { ALL_SCOPE, Scope, scopeArgs } from "./scope";
import { nextReceiptNo } from "./ledger";
import { parsePayment, writePayment, type PayMethod } from "./appointments";
import { visibleTo } from "./customers";

// Müşteri hesabı: randevusuz satışlar, açık bakiyeler ve tahsilat.
// Bakiye = onaylı randevuların kalanı + satışların kalanı. Tamamlanan randevunun kalanı tamamlanırken kasaya yazıldığı için bakiyeye girmez.

export interface OpenItem { kind: "randevu" | "satis" | "salon"; id: string; title: string; date: string; totalTl: number; paidTl: number; balanceTl: number }
export interface SaleRow { id: string; date: string; items: Array<{ name: string; qty: number; unitTl: number }>; totalTl: number; paidTl: number; balanceTl: number; note: string; staffName: string | null }
export interface PaymentRow { kind: "randevu" | "satis" | "salon"; title: string; amountTl: number; method: string; at: string }
export interface CustomerAccount { balanceTl: number; open: OpenItem[]; sales: SaleRow[]; payments: PaymentRow[] }

const round = (n: number) => Math.round(n * 100) / 100;

function checkPhone(phone: string): string {
  const p = normalizePhone(phone);
  if (!p) throw new AppError(422, "validation", ["phone"]);
  return p;
}

async function openItems(tx: Queryable, phone: string, scope: Scope): Promise<OpenItem[]> {
  const [all, staff] = scopeArgs(scope);
  const r = await tx.query<Record<string, unknown>>(
    `SELECT 'randevu' AS kind, a.id, a.service_name AS title, a.starts_at AS at, a.created_at AS ord,
            (COALESCE(a.service_price_tl, s.price_tl, 0) + COALESCE((SELECT sum(qty * unit_price_tl) FROM appointment_items i WHERE i.appointment_id = a.id), 0))::text AS total,
            COALESCE((SELECT sum(amount_tl) FROM appointment_payments p WHERE p.appointment_id = a.id), 0)::text AS paid
     FROM appointments a LEFT JOIN services s ON s.id = a.service_id
     WHERE a.customer_phone = $1 AND a.status = 'onaylandi' AND ($2::boolean OR a.staff_id = $3)
     UNION ALL
     SELECT 'satis', cs.id, COALESCE((SELECT string_agg(name, ', ') FROM customer_sale_items i WHERE i.sale_id = cs.id), 'Satış'), cs.created_at, cs.created_at,
            COALESCE((SELECT sum(qty * unit_price_tl) FROM customer_sale_items i WHERE i.sale_id = cs.id), 0)::text,
            COALESCE((SELECT sum(amount_tl) FROM sale_payments p WHERE p.sale_id = cs.id), 0)::text
     FROM customer_sales cs WHERE cs.customer_phone = $1 AND ($2::boolean OR cs.staff_id = $3)
     UNION ALL
     SELECT 'salon', v.id, 'Salon rezervasyonu' || COALESCE(' · ' || v.contract_no, ''), v.session_date::timestamptz, v.created_at,
            v.price_tl::text,
            COALESCE((SELECT sum(amount_tl) FROM ledger_entries l WHERE l.venue_session_id = v.id AND l.kind = 'gelir'), 0)::text
     FROM venue_sessions v WHERE v.customer_phone = $1 AND v.status = 'aktif' AND v.stage <> 'teklif' AND $2::boolean
     ORDER BY ord, id`,
    [phone, all, staff],
  );
  return r.rows
    .map((x) => {
      const totalTl = Number(x.total), paidTl = Number(x.paid);
      return { kind: x.kind as OpenItem["kind"], id: String(x.id), title: String(x.title).slice(0, 120), date: new Date(x.at as string).toISOString(), totalTl, paidTl, balanceTl: round(totalTl - paidTl) };
    })
    .filter((x) => x.balanceTl > 0);
}

export async function getCustomerAccount(db: Db, tenantId: string, rawPhone: string, scope: Scope = ALL_SCOPE): Promise<CustomerAccount | null> {
  const phone = normalizePhone(rawPhone) ?? rawPhone;
  return withTenant(db, tenantId, async (tx) => {
    if (!(await visibleTo(tx, phone, scope))) return null;
    const [all, staff] = scopeArgs(scope);
    const open = await openItems(tx, phone, scope);
    const s = await tx.query<Record<string, unknown>>(
      `SELECT cs.id, cs.created_at, cs.note, st.name AS staff_name,
              COALESCE((SELECT sum(amount_tl) FROM sale_payments p WHERE p.sale_id = cs.id), 0)::text AS paid
       FROM customer_sales cs LEFT JOIN staff st ON st.id = cs.staff_id
       WHERE cs.customer_phone = $1 AND ($2::boolean OR cs.staff_id = $3) ORDER BY cs.created_at DESC LIMIT 30`,
      [phone, all, staff],
    );
    const ids = s.rows.map((x) => String(x.id));
    const items = ids.length ? (await tx.query<Record<string, unknown>>("SELECT sale_id, name, qty, unit_price_tl::text AS unit FROM customer_sale_items WHERE sale_id = ANY($1)", [ids])).rows : [];
    const sales: SaleRow[] = s.rows.map((x) => {
      const its = items.filter((i) => i.sale_id === x.id).map((i) => ({ name: String(i.name), qty: Number(i.qty), unitTl: Number(i.unit) }));
      const totalTl = round(its.reduce((a, i) => a + i.qty * i.unitTl, 0));
      const paidTl = Number(x.paid);
      return { id: String(x.id), date: new Date(x.created_at as string).toISOString(), items: its, totalTl, paidTl, balanceTl: round(totalTl - paidTl), note: String(x.note), staffName: x.staff_name ? String(x.staff_name) : null };
    });
    const p = await tx.query<Record<string, unknown>>(
      `SELECT 'randevu' AS kind, a.service_name AS title, p.amount_tl::text AS amount, p.method, p.created_at
       FROM appointment_payments p JOIN appointments a ON a.id = p.appointment_id
       WHERE a.customer_phone = $1 AND ($2::boolean OR a.staff_id = $3)
       UNION ALL
       SELECT 'satis', 'Satış', p.amount_tl::text, p.method, p.created_at
       FROM sale_payments p JOIN customer_sales cs ON cs.id = p.sale_id
       WHERE cs.customer_phone = $1 AND ($2::boolean OR cs.staff_id = $3)
       UNION ALL
       SELECT 'salon', l.category, l.amount_tl::text, l.method, l.occurred_at
       FROM ledger_entries l WHERE l.customer_phone = $1 AND l.venue_session_id IS NOT NULL AND l.kind = 'gelir' AND $2::boolean
       ORDER BY created_at DESC LIMIT 30`,
      [phone, all, staff],
    );
    return {
      balanceTl: round(open.reduce((a, o) => a + o.balanceTl, 0)),
      open,
      sales,
      payments: p.rows.map((x) => ({ kind: x.kind as PaymentRow["kind"], title: String(x.title), amountTl: Number(x.amount), method: String(x.method), at: new Date(x.created_at as string).toISOString() })),
    };
  });
}

async function writeSalePayment(tx: Queryable, tenantId: string, sale: { id: string; label: string; staffId: string | null; phone: string }, p: { amountTl: number; method: PayMethod }): Promise<void> {
  const receipt = await nextReceiptNo(tx, tenantId);
  const ledgerId = randomUUID();
  await tx.query(
    `INSERT INTO ledger_entries (id, tenant_id, kind, category, description, amount_tl, method, staff_id, customer_phone, receipt_no)
     VALUES ($1, $2, 'gelir', 'Satış', $3, $4, $5, $6, $7, $8)`,
    [ledgerId, tenantId, sale.label.slice(0, 300), p.amountTl, p.method, sale.staffId, sale.phone, receipt],
  );
  await tx.query("INSERT INTO sale_payments (id, tenant_id, sale_id, amount_tl, method, ledger_entry_id) VALUES ($1, $2, $3, $4, $5, $6)", [randomUUID(), tenantId, sale.id, p.amountTl, p.method, ledgerId]);
}

// Randevusuz satış: ürün ve/veya hizmet kalemleri. Alınan ödeme toplamı aşamaz; kalanı müşterinin bakiyesine yazılır.
// Üyenin satışı kendi personel kaydına yazılır.
export async function createSale(db: Db, tenantId: string, rawPhone: string, raw: unknown, actor?: string, scope: Scope = ALL_SCOPE): Promise<{ id: string; totalTl: number; balanceTl: number }> {
  const phone = checkPhone(rawPhone);
  const b = (raw ?? {}) as Record<string, unknown>;
  const rawItems = Array.isArray(b.items) ? b.items : [];
  const bad: string[] = [];
  if (rawItems.length === 0 || rawItems.length > 20) bad.push("items");
  const items = rawItems.slice(0, 20).map((it) => {
    const x = (it ?? {}) as Record<string, unknown>;
    const productId = typeof x.productId === "string" && x.productId ? x.productId : null;
    const serviceId = typeof x.serviceId === "string" && x.serviceId ? x.serviceId : null;
    const qty = Number(x.qty ?? 1);
    if ((productId ? 1 : 0) + (serviceId ? 1 : 0) !== 1 || !Number.isInteger(qty) || qty < 1 || qty > 99) bad.push("items");
    return { productId, serviceId, qty };
  });
  const note = typeof b.note === "string" ? b.note.trim() : "";
  if (note.length > 500) bad.push("note");
  const customerName = typeof b.customerName === "string" ? b.customerName.trim().slice(0, 120) : "";
  if (bad.length) throw new AppError(422, "validation", [...new Set(bad)]);
  const payment = parsePayment(b.payment);
  if (!scope.all && !scope.staffId) throw new AppError(403, "forbidden");
  const staffId = scope.all ? (typeof b.staffId === "string" && b.staffId ? b.staffId : null) : scope.staffId;

  return withTenant(db, tenantId, async (tx) => {
    if (!scope.all && !(await visibleTo(tx, phone, scope))) throw new AppError(404, "not_found");
    if (staffId && !(await tx.query("SELECT 1 FROM staff WHERE id = $1", [staffId])).rows.length) throw new AppError(422, "validation", ["staffId"]);
    const id = randomUUID();
    await tx.query("INSERT INTO customer_sales (id, tenant_id, customer_phone, staff_id, note) VALUES ($1, $2, $3, $4, $5)", [id, tenantId, phone, staffId, note]);
    let total = 0;
    const names: string[] = [];
    for (const it of items) {
      const r = it.productId
        ? await tx.query<{ name: string; price: string }>("SELECT name, price_tl::text AS price FROM products WHERE id = $1", [it.productId])
        : await tx.query<{ name: string; price: string }>("SELECT name, price_tl::text AS price FROM services WHERE id = $1", [it.serviceId]);
      if (!r.rows.length) throw new AppError(422, "validation", ["items"]);
      const { name, price } = r.rows[0];
      await tx.query(
        "INSERT INTO customer_sale_items (id, tenant_id, sale_id, product_id, service_id, name, qty, unit_price_tl) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
        [randomUUID(), tenantId, id, it.productId, it.serviceId, name, it.qty, price],
      );
      total += Number(price) * it.qty;
      names.push(it.qty > 1 ? `${name} × ${it.qty}` : name);
    }
    total = round(total);
    if (payment && payment.amountTl > total) throw new AppError(422, "validation", ["payment.amountTl"]);
    if (payment) await writeSalePayment(tx, tenantId, { id, label: names.join(", "), staffId, phone }, payment);
    // Kartı olmayan müşteri için ad bilgisiyle kart açılır (varsa dokunulmaz).
    if (customerName.length >= 2) {
      await tx.query("INSERT INTO customer_profiles (tenant_id, customer_phone, name) VALUES ($1, $2, $3) ON CONFLICT (tenant_id, customer_phone) DO NOTHING", [tenantId, phone, customerName]);
    }
    await audit(tx, tenantId, actor, "customer.sale", id, { items: items.length, totalTl: total, paidTl: payment?.amountTl ?? 0 });
    return { id, totalTl: total, balanceTl: round(total - (payment?.amountTl ?? 0)) };
  });
}

// Tahsilat: tutar, müşterinin açık kalemlerine en eski kayıttan (oluşturulma sırası) başlayarak dağıtılır. Açık bakiyeyi aşamaz.
export async function collectPayment(db: Db, tenantId: string, rawPhone: string, raw: unknown, actor?: string, scope: Scope = ALL_SCOPE): Promise<{ balanceTl: number; applied: number }> {
  const phone = checkPhone(rawPhone);
  const p = parsePayment(raw, "payment");
  if (!p) throw new AppError(422, "validation", ["payment.amountTl"]);
  return withTenant(db, tenantId, async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`collect:${tenantId}:${phone}`]);
    if (!(await visibleTo(tx, phone, scope))) throw new AppError(404, "not_found");
    const open = await openItems(tx, phone, scope);
    const balance = round(open.reduce((a, o) => a + o.balanceTl, 0));
    if (p.amountTl > balance + 0.001) throw new AppError(422, "validation", ["payment.amountTl"]);
    let left = p.amountTl;
    let applied = 0;
    for (const o of open) {
      if (left <= 0) break;
      const part = round(Math.min(left, o.balanceTl));
      if (o.kind === "randevu") {
        const a = (await tx.query<Record<string, unknown>>("SELECT service_name, staff_id FROM appointments WHERE id = $1", [o.id])).rows[0];
        await writePayment(tx, tenantId, { id: o.id, serviceName: String(a.service_name), staffId: a.staff_id ? String(a.staff_id) : null, phone }, { amountTl: part, method: p.method });
      } else if (o.kind === "salon") {
        const receipt = await nextReceiptNo(tx, tenantId);
        await tx.query(
          `INSERT INTO ledger_entries (id, tenant_id, kind, category, description, amount_tl, method, customer_phone, venue_session_id, receipt_no)
           VALUES ($1, $2, 'gelir', 'Salon ödemesi', $3, $4, $5, $6, $7, $8)`,
          [randomUUID(), tenantId, `Tahsilat: ${o.title}`.slice(0, 300), part, p.method, phone, o.id, receipt],
        );
      } else {
        const s = (await tx.query<Record<string, unknown>>("SELECT staff_id FROM customer_sales WHERE id = $1", [o.id])).rows[0];
        await writeSalePayment(tx, tenantId, { id: o.id, label: `Tahsilat: ${o.title}`, staffId: s.staff_id ? String(s.staff_id) : null, phone }, { amountTl: part, method: p.method });
      }
      left = round(left - part);
      applied++;
    }
    await audit(tx, tenantId, actor, "customer.collect", phone, { amountTl: p.amountTl, method: p.method, items: applied });
    return { balanceTl: round(balance - p.amountTl), applied };
  });
}
