import { randomUUID } from "node:crypto";
import { Db, Queryable, withTenant } from "./db";
import { AppError } from "./errors";
import { audit, normalizePhone } from "./service";
import { ALL_SCOPE, Scope, scopeArgs } from "./scope";
import { visibleTo } from "./customers";
import { CONTRACT_FIELDS, DEFAULT_CONTRACT_BODY, DEFAULT_CONTRACT_TITLE, fillContract } from "./contract-fields";

// Sözleşmeler: işletme şablonları (sahip düzenler) ve müşteriye özel sözleşmeler.
// Müşteri sözleşmesi oluşturulurken şablondaki {alan} işaretleri müşteri, işletme ve randevu bilgileriyle doldurulur;
// sonrasında metin serbestçe düzenlenebilir. Üye yalnızca kendi müşterilerinin sözleşmelerini görür.

export { CONTRACT_FIELDS };
export interface ContractTemplate { id: string; title: string; body: string; updatedAt: string }
export interface CustomerContract { id: string; customerPhone: string; title: string; body: string; status: "taslak" | "imzalandi" | "iptal" | "imza_bekliyor" | "kismen_imzalandi" | "tamamlandi"; createdAt: string; updatedAt: string; kind: "basit" | "salon"; contractNo: string | null }
const STATUSES = ["taslak", "imzalandi", "iptal"] as const;

function parseText(b: Record<string, unknown>): { title: string; body: string } {
  const title = typeof b.title === "string" ? b.title.trim() : "";
  const body = typeof b.body === "string" ? b.body.replace(/\r\n/g, "\n").trim() : "";
  const bad: string[] = [];
  if (title.length < 2 || title.length > 120) bad.push("title");
  if (body.length < 1 || body.length > 20000) bad.push("body");
  if (bad.length) throw new AppError(422, "validation", bad);
  return { title, body };
}

const toTemplate = (x: Record<string, unknown>): ContractTemplate => ({ id: String(x.id), title: String(x.title), body: String(x.body), updatedAt: new Date(x.updated_at as string).toISOString() });
const toContract = (x: Record<string, unknown>): CustomerContract => ({
  id: String(x.id), customerPhone: String(x.customer_phone), title: String(x.title), body: String(x.body), status: x.status as CustomerContract["status"],
  createdAt: new Date(x.created_at as string).toISOString(), updatedAt: new Date(x.updated_at as string).toISOString(),
  kind: x.kind === "salon" ? "salon" : "basit", contractNo: x.contract_no ? String(x.contract_no) : null,
});

// Şablonlar. Hiç şablon yoksa varsayılan bir hizmet sözleşmesi oluşturulur.
export async function listTemplates(db: Db, tenantId: string): Promise<ContractTemplate[]> {
  return withTenant(db, tenantId, async (tx) => {
    let r = await tx.query<Record<string, unknown>>("SELECT id, title, body, updated_at FROM contract_templates WHERE kind = 'basit' ORDER BY created_at");
    if (!r.rows.length) {
      await tx.query("INSERT INTO contract_templates (id, tenant_id, title, body) VALUES ($1, $2, $3, $4)", [randomUUID(), tenantId, DEFAULT_CONTRACT_TITLE, DEFAULT_CONTRACT_BODY]);
      r = await tx.query<Record<string, unknown>>("SELECT id, title, body, updated_at FROM contract_templates WHERE kind = 'basit' ORDER BY created_at");
    }
    return r.rows.map(toTemplate);
  });
}

export async function saveTemplate(db: Db, tenantId: string, id: string | null, raw: unknown, actor?: string): Promise<string> {
  const { title, body } = parseText((raw ?? {}) as Record<string, unknown>);
  return withTenant(db, tenantId, async (tx) => {
    if (id) {
      const r = await tx.query("UPDATE contract_templates SET title = $2, body = $3, updated_at = now() WHERE id = $1 AND kind = 'basit' RETURNING id", [id, title, body]);
      if (!r.rows.length) throw new AppError(404, "not_found");
    } else {
      const n = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM contract_templates WHERE kind = 'basit'");
      if (n.rows[0].n >= 20) throw new AppError(422, "validation", ["limit"]);
      id = randomUUID();
      await tx.query("INSERT INTO contract_templates (id, tenant_id, title, body) VALUES ($1, $2, $3, $4)", [id, tenantId, title, body]);
    }
    await audit(tx, tenantId, actor, "contract_template.save", id, { title });
    return id;
  });
}

export async function deleteTemplate(db: Db, tenantId: string, id: string, actor?: string): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    const r = await tx.query("DELETE FROM contract_templates WHERE id = $1 AND kind = 'basit' RETURNING title", [id]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    await audit(tx, tenantId, actor, "contract_template.delete", id, {});
  });
}

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(n);
const DATE = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" });
const TIME = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

// Alan değerleri: müşteri kartı, işletme profili ve müşterinin sıradaki (yoksa son) randevusu.
async function fieldValues(tx: Queryable, tenantId: string, phone: string, scope: Scope): Promise<Record<string, string>> {
  const t = await tx.query<Record<string, unknown>>("SELECT name FROM tenants WHERE id = $1", [tenantId]);
  const prof = await tx.query<Record<string, unknown>>("SELECT phone, address FROM tenant_profiles WHERE tenant_id = $1", [tenantId]);
  const c = await tx.query<Record<string, unknown>>("SELECT name, email FROM customer_profiles WHERE customer_phone = $1", [phone]);
  const a = await tx.query<Record<string, unknown>>(
    `SELECT a.id, a.customer_name, a.service_name, a.starts_at,
            (COALESCE(a.service_price_tl, s.price_tl, 0) + COALESCE((SELECT sum(qty * unit_price_tl) FROM appointment_items i WHERE i.appointment_id = a.id), 0))::text AS total,
            COALESCE((SELECT sum(amount_tl) FROM appointment_payments p WHERE p.appointment_id = a.id), 0)::text AS paid
     FROM appointments a LEFT JOIN services s ON s.id = a.service_id
     WHERE a.customer_phone = $1 AND a.status <> 'iptal' AND ($2::boolean OR a.staff_id = $3)
     ORDER BY (a.starts_at >= now()) DESC, CASE WHEN a.starts_at >= now() THEN a.starts_at END ASC, a.starts_at DESC LIMIT 1`,
    [phone, ...scopeArgs(scope)],
  );
  const appt = a.rows[0];
  const total = appt ? Number(appt.total) : 0;
  const paid = appt ? Number(appt.paid) : 0;
  return {
    musteri_adi: String(c.rows[0]?.name || appt?.customer_name || ""),
    musteri_telefon: `+${phone}`,
    musteri_eposta: String(c.rows[0]?.email ?? ""),
    isletme_adi: String(t.rows[0]?.name ?? ""),
    isletme_adresi: String(prof.rows[0]?.address ?? ""),
    isletme_telefonu: String(prof.rows[0]?.phone ?? ""),
    bugun: DATE.format(new Date()),
    hizmet: appt ? String(appt.service_name) : "",
    randevu_tarihi: appt ? DATE.format(new Date(appt.starts_at as string)) : "",
    randevu_saati: appt ? TIME.format(new Date(appt.starts_at as string)) : "",
    toplam_tutar: appt ? TL(total) : "",
    odenen_tutar: appt ? TL(paid) : "",
    kalan_bakiye: appt ? TL(Math.max(0, total - paid)) : "",
  };
}

export async function listCustomerContracts(db: Db, tenantId: string, rawPhone: string, scope: Scope = ALL_SCOPE): Promise<CustomerContract[] | null> {
  const phone = normalizePhone(rawPhone) ?? rawPhone;
  return withTenant(db, tenantId, async (tx) => {
    if (!(await visibleTo(tx, phone, scope))) return null;
    const r = await tx.query<Record<string, unknown>>("SELECT * FROM customer_contracts WHERE customer_phone = $1 ORDER BY created_at DESC LIMIT 50", [phone]);
    return r.rows.map(toContract);
  });
}

export async function createCustomerContract(db: Db, tenantId: string, rawPhone: string, raw: unknown, actor?: string, scope: Scope = ALL_SCOPE): Promise<string> {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new AppError(422, "validation", ["phone"]);
  const templateId = typeof (raw as Record<string, unknown> | null)?.templateId === "string" ? String((raw as Record<string, unknown>).templateId) : "";
  if (!templateId) throw new AppError(422, "validation", ["templateId"]);
  return withTenant(db, tenantId, async (tx) => {
    if (!(await visibleTo(tx, phone, scope))) throw new AppError(404, "not_found");
    const t = await tx.query<Record<string, unknown>>("SELECT id, title, body FROM contract_templates WHERE id = $1 AND kind = 'basit'", [templateId]);
    if (!t.rows.length) throw new AppError(422, "validation", ["templateId"]);
    const values = await fieldValues(tx, tenantId, phone, scope);
    const id = randomUUID();
    await tx.query(
      "INSERT INTO customer_contracts (id, tenant_id, customer_phone, template_id, title, body) VALUES ($1, $2, $3, $4, $5, $6)",
      [id, tenantId, phone, templateId, String(t.rows[0].title), fillContract(String(t.rows[0].body), values).slice(0, 20000)],
    );
    await audit(tx, tenantId, actor, "contract.create", id, { templateId });
    return id;
  });
}

async function loadVisible(tx: Queryable, id: string, scope: Scope): Promise<Record<string, unknown>> {
  const r = await tx.query<Record<string, unknown>>("SELECT * FROM customer_contracts WHERE id = $1", [id]);
  if (!r.rows.length || !(await visibleTo(tx, String(r.rows[0].customer_phone), scope))) throw new AppError(404, "not_found");
  return r.rows[0];
}

export async function getContract(db: Db, tenantId: string, id: string, scope: Scope = ALL_SCOPE): Promise<(CustomerContract & { tenantName: string; customerName: string }) | null> {
  return withTenant(db, tenantId, async (tx) => {
    try {
      const row = await loadVisible(tx, id, scope);
      const t = await tx.query<{ name: string }>("SELECT name FROM tenants WHERE id = $1", [tenantId]);
      const c = await tx.query<{ name: string }>(
        "SELECT COALESCE(NULLIF((SELECT name FROM customer_profiles WHERE customer_phone = $1), ''), (SELECT customer_name FROM appointments WHERE customer_phone = $1 ORDER BY starts_at DESC LIMIT 1), '') AS name",
        [row.customer_phone],
      );
      return { ...toContract(row), tenantName: t.rows[0]?.name ?? "", customerName: c.rows[0]?.name ?? "" };
    } catch (e) {
      if (e instanceof AppError && e.status === 404) return null;
      throw e;
    }
  });
}

export async function updateContract(db: Db, tenantId: string, id: string, raw: unknown, actor?: string, scope: Scope = ALL_SCOPE): Promise<void> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const { title, body } = parseText(b);
  const status = typeof b.status === "string" ? b.status : "taslak";
  if (!(STATUSES as readonly string[]).includes(status)) throw new AppError(422, "validation", ["status"]);
  await withTenant(db, tenantId, async (tx) => {
    const row = await loadVisible(tx, id, scope);
    if (row.kind === "salon") throw new AppError(409, "managed_contract"); // salon sözleşmeleri sözleşme modülünden yönetilir
    await tx.query("UPDATE customer_contracts SET title = $2, body = $3, status = $4, updated_at = now() WHERE id = $1", [id, title, body, status]);
    await audit(tx, tenantId, actor, "contract.update", id, { status });
  });
}

export async function deleteContract(db: Db, tenantId: string, id: string, actor?: string, scope: Scope = ALL_SCOPE): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    const row = await loadVisible(tx, id, scope);
    if (row.kind === "salon") throw new AppError(409, "managed_contract");
    await tx.query("DELETE FROM customer_contracts WHERE id = $1", [id]);
    await audit(tx, tenantId, actor, "contract.delete", id, {});
  });
}
