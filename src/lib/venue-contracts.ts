import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Db, Queryable, withTenant } from "./db";
import { AppError } from "./errors";
import { audit } from "./service";
import { requireVenueModule } from "./venue";
import { nextContractNo, readReservation } from "./venue-booking";
import { EVENT_TYPES, eventTypeLabel, SEATINGS } from "./venue-quote";
import { findPreset, PRESETS } from "./contract-presets";
import { contractPdf } from "./contract-pdf";
import { canvasSignature, CONSENT_TEXT } from "./signature-provider";
import { validTc } from "./tc";
import {
  docText, maskTc, parseLayout, renderDoc, sampleSnapshot, CLAUSE_LIBRARY, DOC_TYPES, isDocType,
  type DocType, type Layout, type RDoc, type Snapshot,
} from "./contract-layout";

// Düğün salonu sözleşme yönetimi. Şablonlar sürümlüdür; sözleşme oluşturulduğu andaki şablon sürümünü ve verilerin
// değişmez görüntüsünü (snapshot) saklar. İçerik özeti (sha256) imzalarla birlikte kaydedilir; imzalı içerik değişmez,
// değişiklik yeni revizyon olarak açılır. Dijital imza: ekranda çizilen imza + elektronik onay (5070 kapsamında güvenli
// elektronik imza değildir; sağlayıcı katmanı signature-provider.ts).

export type ContractStatus = "taslak" | "imza_bekliyor" | "kismen_imzalandi" | "imzalandi" | "iptal" | "tamamlandi";
export const STATUS_LABEL: Record<ContractStatus, string> = {
  taslak: "Taslak", imza_bekliyor: "İmzalanmayı bekliyor", kismen_imzalandi: "Kısmen imzalandı", imzalandi: "İmzalandı", iptal: "İptal edildi", tamamlandi: "Tamamlandı",
};
export type SignMethod = "dijital" | "islak";

export interface ContractSettings {
  logo: string | null; headerText: string; footerText: string; pageNumbers: boolean; linkDays: number; defaultSignMethod: SignMethod;
  dayStart: string; dayEnd: string; nightStart: string; nightEnd: string;
}
export interface TemplateRow { id: string; title: string; docType: DocType; eventType: string | null; status: "taslak" | "aktif" | "arsiv"; isDefault: boolean; version: number; layout: Layout; updatedAt: string; dirty: boolean; used: number }
export interface ClauseRow { id: string; category: string; title: string; body: string }
export interface ContractListRow {
  id: string; no: string; customerName: string; customerPhone: string; eventType: string; eventDate: string | null; totalTl: number;
  signMethod: SignMethod; status: ContractStatus; createdAt: string; reservationId: string | null; revisionNo: number; superseded: boolean; signExpiresAt: string | null; sentAt: string | null;
  signedParties: string[]; docType: DocType;
}
export interface ContractDetail extends ContractListRow {
  title: string; templateTitle: string; templateVersion: number | null; snapshot: Snapshot; contentHash: string | null; doc: RDoc;
  signatures: Array<{ party: "isletme" | "musteri"; name: string; signedAt: string; ip: string | null; userAgent: string | null; contentHash: string }>;
  documents: Array<{ id: string; kind: string; fileName: string; mime: string; size: number; sha256: string; createdAt: string }>;
  events: Array<{ action: string; actor: string | null; detail: Record<string, unknown>; createdAt: string }>;
  revisions: Array<{ id: string; no: string; revisionNo: number; status: ContractStatus }>;
  revisionOf: string | null; supersededBy: string | null; cancelReason: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const sha = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");
const tokenHash = (t: string) => sha(`contract-sign:${t}`);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const hm = (v: unknown) => (typeof v === "string" ? v.slice(0, 5) : "");

async function gate(db: Db, tenantId: string) { await requireVenueModule(db, tenantId, "venue_contracts"); }
async function event(tx: Queryable, tenantId: string, contractId: string, action: string, actor: string | null, detail: Record<string, unknown> = {}) {
  await tx.query("INSERT INTO contract_events (id, tenant_id, contract_id, action, actor, detail) VALUES ($1, $2, $3, $4, $5, $6)", [randomUUID(), tenantId, contractId, action, actor, JSON.stringify(detail)]);
}
// İmza içeriği için kararlı JSON (anahtar sırası sabit).
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}
export const contentHash = (layout: Layout, snapshot: Snapshot) => sha(stable({ layout, snapshot }));

// ---------- Ayarlar ----------
async function readSettings(tx: Queryable): Promise<ContractSettings> {
  const r = await tx.query<Record<string, unknown>>("SELECT * FROM contract_settings LIMIT 1");
  const x = r.rows[0];
  return {
    logo: x?.logo ? String(x.logo) : null, headerText: String(x?.header_text ?? ""), footerText: String(x?.footer_text ?? ""), pageNumbers: x ? Boolean(x.page_numbers) : true,
    linkDays: x ? Number(x.link_days) : 7, defaultSignMethod: (x?.default_sign_method as SignMethod) ?? "dijital",
    dayStart: x ? hm(x.day_start) : "12:00", dayEnd: x ? hm(x.day_end) : "17:00", nightStart: x ? hm(x.night_start) : "19:00", nightEnd: x ? hm(x.night_end) : "23:59",
  };
}
export async function getContractSettings(db: Db, tenantId: string): Promise<ContractSettings> {
  await gate(db, tenantId);
  return withTenant(db, tenantId, readSettings);
}
export async function saveContractSettings(db: Db, tenantId: string, raw: unknown, actor?: string): Promise<ContractSettings> {
  await gate(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad: string[] = [];
  const logo = b.logo === null || b.logo === "" ? null : typeof b.logo === "string" ? b.logo : undefined;
  if (logo !== undefined && logo !== null && (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo) || logo.length > 400000)) bad.push("logo");
  const text = (k: string) => (typeof b[k] === "string" ? (b[k] as string).trim() : "");
  if (text("headerText").length > 300) bad.push("headerText");
  if (text("footerText").length > 300) bad.push("footerText");
  const days = Number(b.linkDays ?? 7);
  if (!Number.isInteger(days) || days < 1 || days > 60) bad.push("linkDays");
  const method = b.defaultSignMethod === "islak" ? "islak" : "dijital";
  for (const k of ["dayStart", "dayEnd", "nightStart", "nightEnd"]) if (!TIME.test(String(b[k] ?? ""))) bad.push(k);
  if (bad.length) throw new AppError(422, "validation", bad);
  return withTenant(db, tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO contract_settings (tenant_id, logo, header_text, footer_text, page_numbers, link_days, default_sign_method, day_start, day_end, night_start, night_end)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (tenant_id) DO UPDATE SET logo = CASE WHEN $12 THEN EXCLUDED.logo ELSE contract_settings.logo END, header_text = EXCLUDED.header_text,
         footer_text = EXCLUDED.footer_text, page_numbers = EXCLUDED.page_numbers, link_days = EXCLUDED.link_days, default_sign_method = EXCLUDED.default_sign_method,
         day_start = EXCLUDED.day_start, day_end = EXCLUDED.day_end, night_start = EXCLUDED.night_start, night_end = EXCLUDED.night_end`,
      [tenantId, logo ?? null, text("headerText"), text("footerText"), b.pageNumbers !== false, days, method, b.dayStart, b.dayEnd, b.nightStart, b.nightEnd, logo !== undefined],
    );
    await audit(tx, tenantId, actor, "contract.settings", tenantId, {});
    return readSettings(tx);
  });
}

// ---------- Madde kütüphanesi ----------
export async function listClauses(db: Db, tenantId: string): Promise<ClauseRow[]> {
  await gate(db, tenantId);
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<Record<string, unknown>>("SELECT id, category, title, body FROM contract_clauses ORDER BY category, title");
    return r.rows.map((x) => ({ id: String(x.id), category: String(x.category), title: String(x.title), body: String(x.body) }));
  });
}
export async function saveClause(db: Db, tenantId: string, id: string | null, raw: unknown, actor?: string): Promise<string> {
  await gate(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  const category = typeof b.category === "string" ? b.category.trim().slice(0, 60) : "";
  const title = typeof b.title === "string" ? b.title.trim() : "";
  const body = typeof b.body === "string" ? b.body.trim() : "";
  if (title.length < 1 || title.length > 160 || body.length < 1 || body.length > 5000) throw new AppError(422, "validation", ["title", "body"]);
  return withTenant(db, tenantId, async (tx) => {
    const cid = id ?? randomUUID();
    if (id) {
      const r = await tx.query("UPDATE contract_clauses SET category = $2, title = $3, body = $4 WHERE id = $1 RETURNING id", [id, category, title, body]);
      if (!r.rows.length) throw new AppError(404, "not_found");
    } else {
      const n = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM contract_clauses");
      if (n.rows[0].n >= 200) throw new AppError(422, "validation", ["limit"]);
      await tx.query("INSERT INTO contract_clauses (id, tenant_id, category, title, body) VALUES ($1, $2, $3, $4, $5)", [cid, tenantId, category, title, body]);
    }
    await audit(tx, tenantId, actor, "contract.clause.save", cid, { title });
    return cid;
  });
}
export async function deleteClause(db: Db, tenantId: string, id: string, actor?: string): Promise<void> {
  await gate(db, tenantId);
  await withTenant(db, tenantId, async (tx) => {
    const r = await tx.query("DELETE FROM contract_clauses WHERE id = $1 RETURNING id", [id]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    await audit(tx, tenantId, actor, "contract.clause.delete", id, {});
  });
}

// ---------- Şablonlar ----------
// layout: üzerinde çalışılan kopya. Yayınlanan her hâl contract_template_versions'a değişmez sürüm olarak yazılır.
async function publishVersion(tx: Queryable, tenantId: string, templateId: string, title: string, layout: Layout, actor: string | null): Promise<number> {
  const r = await tx.query<{ v: number }>("UPDATE contract_templates SET version = version + 1, status = 'aktif', updated_at = now() WHERE id = $1 RETURNING version AS v", [templateId]);
  const v = r.rows[0].v;
  await tx.query("INSERT INTO contract_template_versions (id, tenant_id, template_id, version, title, layout, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7)",
    [randomUUID(), tenantId, templateId, v, title, JSON.stringify(layout), actor]);
  return v;
}

// İlk kullanımda örnek şablon kütüphanesi (yayınlanmış) bir kez eklenir; Düğün Sözleşmesi varsayılan olur.
async function ensureTemplates(tx: Queryable, tenantId: string) {
  const seeded = await tx.query<{ s: boolean }>("SELECT samples_seeded AS s FROM contract_settings LIMIT 1");
  if (seeded.rows[0]?.s) return;
  await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`contract-samples:${tenantId}`]);
  const again = await tx.query<{ s: boolean }>("SELECT samples_seeded AS s FROM contract_settings LIMIT 1");
  if (again.rows[0]?.s) return;
  const existing = await tx.query<{ title: string; is_default: boolean }>("SELECT title, is_default FROM contract_templates WHERE kind = 'salon'");
  const have = new Set(existing.rows.map((r) => r.title));
  const hasDefault = existing.rows.some((r) => r.is_default);
  for (const p of PRESETS) {
    if (have.has(p.title) || have.size >= 30) continue;
    const layout = p.build();
    const id = randomUUID();
    await tx.query("INSERT INTO contract_templates (id, tenant_id, title, body, kind, event_type, status, is_default, layout) VALUES ($1, $2, $3, '-', 'salon', $4, 'taslak', $5, $6)",
      [id, tenantId, p.title, p.eventType, !hasDefault && p.key === "dugun", JSON.stringify(layout)]);
    await publishVersion(tx, tenantId, id, layout.title, layout, null);
    have.add(p.title);
  }
  await tx.query("INSERT INTO contract_settings (tenant_id, samples_seeded) VALUES ($1, true) ON CONFLICT (tenant_id) DO UPDATE SET samples_seeded = true", [tenantId]);
}

export async function listContractTemplates(db: Db, tenantId: string): Promise<TemplateRow[]> {
  await gate(db, tenantId);
  return withTenant(db, tenantId, async (tx) => {
    await ensureTemplates(tx, tenantId);
    const r = await tx.query<Record<string, unknown>>(
      `SELECT t.id, t.title, t.event_type, t.status, t.is_default, t.version, t.layout, t.updated_at,
              (SELECT layout FROM contract_template_versions v WHERE v.template_id = t.id ORDER BY version DESC LIMIT 1) AS published,
              (SELECT count(*)::int FROM customer_contracts c WHERE c.template_id = t.id) AS used
       FROM contract_templates t WHERE t.kind = 'salon' ORDER BY t.status = 'arsiv', t.is_default DESC, t.created_at`);
    return r.rows.map((x) => ({
      id: String(x.id), title: String(x.title), docType: (x.layout as Layout)?.docType ?? "sozlesme", eventType: x.event_type ? String(x.event_type) : null, status: x.status as TemplateRow["status"], isDefault: Boolean(x.is_default),
      version: Number(x.version), layout: x.layout as Layout, updatedAt: new Date(x.updated_at as string).toISOString(),
      dirty: stable(x.layout) !== stable(x.published), used: Number(x.used),
    }));
  });
}
export async function getContractTemplate(db: Db, tenantId: string, id: string): Promise<TemplateRow> {
  const all = await listContractTemplates(db, tenantId);
  const t = all.find((x) => x.id === id);
  if (!t) throw new AppError(404, "not_found");
  return t;
}

// Yeni şablon: hazır şablondan, var olan bir şablonun kopyasından ya da boş.
export async function createContractTemplate(db: Db, tenantId: string, raw: unknown, actor?: string): Promise<string> {
  await gate(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  const preset = findPreset(b.preset);
  return withTenant(db, tenantId, async (tx) => {
    const n = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM contract_templates WHERE kind = 'salon'");
    if (n.rows[0].n >= 30) throw new AppError(422, "validation", ["limit"]);
    let layout: Layout, eventType: string | null = preset?.eventType ?? null;
    if (typeof b.copyOf === "string") {
      const src = await tx.query<Record<string, unknown>>("SELECT title, layout, event_type FROM contract_templates WHERE id = $1 AND kind = 'salon'", [b.copyOf]);
      if (!src.rows[0]) throw new AppError(404, "not_found");
      layout = { ...(src.rows[0].layout as Layout), title: `${String(src.rows[0].title)} (kopya)` };
      eventType = src.rows[0].event_type ? String(src.rows[0].event_type) : null;
    } else if (preset) layout = preset.build();
    else layout = { title: "Yeni sözleşme", description: "Sözleşme No: {{sozlesme_numarasi}}", showLogo: true, showBusiness: true, blocks: [{ id: "p1", type: "parties" }, { id: "s1", type: "signatures" }] };
    const id = randomUUID();
    await tx.query("INSERT INTO contract_templates (id, tenant_id, title, body, kind, event_type, status, layout) VALUES ($1, $2, $3, '-', 'salon', $4, 'taslak', $5)",
      [id, tenantId, layout.title.slice(0, 120), eventType, JSON.stringify(layout)]);
    await audit(tx, tenantId, actor, "contract_template.create", id, { preset: preset?.key ?? null });
    return id;
  });
}

// Örnek şablonları toplu ekler: kütüphanede olup işletmede aynı adla bulunmayanlar yayınlanmış olarak eklenir.
export async function addSampleTemplates(db: Db, tenantId: string, actor?: string, keys?: string[]): Promise<number> {
  await gate(db, tenantId);
  return withTenant(db, tenantId, async (tx) => {
    await ensureTemplates(tx, tenantId);
    const have = new Set((await tx.query<{ title: string }>("SELECT title FROM contract_templates WHERE kind = 'salon'")).rows.map((r) => r.title));
    const n0 = (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM contract_templates WHERE kind = 'salon'")).rows[0].n;
    let added = 0;
    for (const p of PRESETS) {
      if (keys && !keys.includes(p.key)) continue;
      if (have.has(p.title) || n0 + added >= 30) continue;
      const layout = p.build();
      const id = randomUUID();
      await tx.query("INSERT INTO contract_templates (id, tenant_id, title, body, kind, event_type, status, layout) VALUES ($1, $2, $3, '-', 'salon', $4, 'taslak', $5)",
        [id, tenantId, p.title, p.eventType, JSON.stringify(layout)]);
      await publishVersion(tx, tenantId, id, layout.title, layout, actor ?? null);
      added++;
    }
    await audit(tx, tenantId, actor, "contract_template.samples", tenantId, { added });
    return added;
  });
}

// Kaydet: çalışılan kopya. publish=true ise yeni sürüm yayınlanır ve şablon aktif olur.
export async function saveContractTemplate(db: Db, tenantId: string, id: string, raw: unknown, actor?: string): Promise<{ version: number }> {
  await gate(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  const layout = parseLayout(b.layout);
  if (!layout) throw new AppError(422, "validation", ["layout"]);
  const eventType = b.eventType === null || b.eventType === "" ? null : typeof b.eventType === "string" && EVENT_TYPES.some((p) => p.key === b.eventType) ? b.eventType : undefined;
  if (eventType === undefined) throw new AppError(422, "validation", ["eventType"]);
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<{ version: number }>("UPDATE contract_templates SET title = $2, layout = $3, event_type = $4, updated_at = now() WHERE id = $1 AND kind = 'salon' RETURNING version",
      [id, layout.title.slice(0, 120), JSON.stringify(layout), eventType]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    let version = r.rows[0].version;
    if (b.publish === true) version = await publishVersion(tx, tenantId, id, layout.title, layout, actor ?? null);
    if (b.isDefault === true) {
      await tx.query("UPDATE contract_templates SET is_default = false WHERE kind = 'salon' AND COALESCE(event_type, '') = COALESCE($1, '')", [eventType]);
      await tx.query("UPDATE contract_templates SET is_default = true WHERE id = $1", [id]);
    } else if (b.isDefault === false) await tx.query("UPDATE contract_templates SET is_default = false WHERE id = $1", [id]);
    await audit(tx, tenantId, actor, b.publish === true ? "contract_template.publish" : "contract_template.save", id, { version });
    return { version };
  });
}
export async function archiveContractTemplate(db: Db, tenantId: string, id: string, archived: boolean, actor?: string): Promise<void> {
  await gate(db, tenantId);
  await withTenant(db, tenantId, async (tx) => {
    const r = await tx.query("UPDATE contract_templates SET status = CASE WHEN $2 THEN 'arsiv' WHEN version > 0 THEN 'aktif' ELSE 'taslak' END, is_default = CASE WHEN $2 THEN false ELSE is_default END WHERE id = $1 AND kind = 'salon' RETURNING id", [id, archived]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    await audit(tx, tenantId, actor, "contract_template.archive", id, { archived });
  });
}

// Şablon önizleme PDF'i (örnek verilerle).
export async function templatePreviewPdf(db: Db, tenantId: string, raw: unknown): Promise<Uint8Array> {
  await gate(db, tenantId);
  const layout = parseLayout((raw as Record<string, unknown> | null)?.layout);
  if (!layout) throw new AppError(422, "validation", ["layout"]);
  const { business, settings } = await withTenant(db, tenantId, async (tx) => ({ business: await businessInfo(tx, tenantId), settings: await readSettings(tx) }));
  const doc = renderDoc(layout, sampleSnapshot({ ...business, logo: settings.logo ?? business.logo }));
  return contractPdf(doc, { headerText: settings.headerText, footerText: settings.footerText, pageNumbers: settings.pageNumbers, watermark: "ÖRNEK" });
}

async function businessInfo(tx: Queryable, tenantId: string) {
  const t = await tx.query<{ name: string }>("SELECT name FROM tenants WHERE id = $1", [tenantId]);
  const p = await tx.query<Record<string, unknown>>("SELECT address, phone, logo FROM tenant_profiles LIMIT 1");
  const logo = typeof p.rows[0]?.logo === "string" && /^data:image\/(png|jpe?g);base64,/.test(String(p.rows[0].logo)) ? String(p.rows[0].logo) : null;
  return { name: t.rows[0]?.name ?? "", address: String(p.rows[0]?.address ?? ""), phone: String(p.rows[0]?.phone ?? ""), logo };
}

// ---------- Anlık görüntü ----------
const fmtPhone = (p: string) => (p.startsWith("90") && p.length === 12 ? `+90 ${p.slice(2, 5)} ${p.slice(5, 8)} ${p.slice(8, 10)} ${p.slice(10)}` : p);
async function buildSnapshot(tx: Queryable, tenantId: string, reservationId: string, no: string, revision: number, docType: DocType): Promise<{ snapshot: Snapshot; phone: string; eventType: string }> {
  const res = await readReservation(tx, reservationId);
  if (!res || res.status === "iptal") throw new AppError(404, "not_found");
  // Teklif aşamasındaki rezervasyondan yalnızca teklif belgesi hazırlanır.
  if (res.stage === "teklif" && docType !== "teklif") throw new AppError(409, "reservation_is_offer");
  if (!res.customerPhone) throw new AppError(422, "validation", ["customerPhone"]);
  const settings = await readSettings(tx);
  const business = await businessInfo(tx, tenantId);
  const c = await tx.query<Record<string, unknown>>("SELECT name, email, tc_no, address FROM customer_profiles WHERE customer_phone = $1", [res.customerPhone]);
  const cu = c.rows[0];
  const times = await tx.query<{ s: string | null; e: string | null }>("SELECT start_time::text AS s, end_time::text AS e FROM venue_sessions WHERE id = $1", [reservationId]);
  const inst = await tx.query<Record<string, unknown>>("SELECT title, due_date::text AS d, amount_tl::float8 AS a FROM customer_installments WHERE customer_phone = $1 ORDER BY due_date", [res.customerPhone]);
  const start = hm(times.rows[0]?.s) || (res.slot === "gece" ? settings.nightStart : settings.dayStart);
  const end = hm(times.rows[0]?.e) || (res.slot === "gece" ? settings.nightEnd : settings.dayEnd);
  const installments = inst.rows.map((i) => ({ title: String(i.title), dueDate: String(i.d), amountTl: Number(i.a) }));
  // Ödeme seçenekleri (teklif belgesi için): indirim sonrası tutar üzerinden peşin ve kaporalı fiyat.
  const vs = await tx.query<{ p: string; d: string }>("SELECT pesin_pct::text AS p, deposit_pct::text AS d FROM venue_settings LIMIT 1");
  const pesinPct = vs.rows[0] ? Number(vs.rows[0].p) : 10, depositPct = vs.rows[0] ? Number(vs.rows[0].d) : 30;
  const base = r2(Math.max(0, res.quote.listTl - res.quote.discountTl));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const snapshot: Snapshot = {
    v: 1,
    business: { ...business, logo: settings.logo ?? business.logo },
    customer: { name: String(cu?.name || res.coupleName), phone: fmtPhone(res.customerPhone), email: String(cu?.email ?? ""), address: String(cu?.address ?? ""), tc: String(cu?.tc_no ?? "") },
    event: {
      type: res.eventType, typeLabel: eventTypeLabel(res.eventType), date: res.date, slot: res.slot, slotLabel: res.slot === "gece" ? "Gece" : "Gündüz", start, end, hall: res.hallName,
      guests: res.guestCount, seating: SEATINGS.find((x) => x.key === res.seating && x.key !== "")?.label ?? "", packageName: res.packageName,
      menu: res.items.map((i) => ({ category: i.category, name: i.name, mode: i.mode, replaces: i.replacesName })), extras: res.extras,
    },
    finance: {
      listTl: res.quote.listTl, discountTl: res.quote.discountTl, pesinDiscountTl: res.quote.pesinDiscountTl, totalTl: res.priceTl, depositTl: res.depositTl,
      paidTl: res.paidTl, balanceTl: res.balanceTl, option: res.paymentOption,
      payments: res.payments.map((p) => ({ date: p.at.slice(0, 10), label: p.category, amountTl: p.amountTl })),
      installments: installments.filter((i) => i.dueDate >= new Date().toISOString().slice(0, 10)),
      lastDue: installments.length ? installments[installments.length - 1].dueDate : res.date,
      pesinTl: r2(base * (1 - pesinPct / 100)), pesinPct, kaporaliTl: base, kaporaliDepositTl: r2((base * depositPct) / 100), depositPct,
    },
    contract: { no, date: today, revision, docType, validUntil: new Date(Date.parse(`${today}T12:00:00Z`) + 7 * 86400000).toISOString().slice(0, 10) },
  };
  return { snapshot, phone: res.customerPhone, eventType: res.eventType };
}

async function pickTemplate(tx: Queryable, templateId: string | null, eventType: string, docType: DocType = "sozlesme"): Promise<{ id: string; title: string; versionId: string; version: number; layout: Layout; docType: DocType }> {
  const q = templateId
    ? await tx.query<Record<string, unknown>>("SELECT t.id, t.title FROM contract_templates t WHERE t.id = $1 AND t.kind = 'salon' AND t.status <> 'arsiv'", [templateId])
    : await tx.query<Record<string, unknown>>(
      `SELECT t.id, t.title FROM contract_templates t WHERE t.kind = 'salon' AND t.status = 'aktif' AND COALESCE(t.layout->>'docType', 'sozlesme') = $2
       ORDER BY (t.event_type = $1 AND t.is_default) DESC, (t.event_type = $1) DESC, t.is_default DESC, t.created_at LIMIT 1`, [eventType, docType]);
  const t = q.rows[0];
  if (!t) throw new AppError(422, "validation", ["templateId"]);
  const v = await tx.query<Record<string, unknown>>("SELECT id, version, layout FROM contract_template_versions WHERE template_id = $1 ORDER BY version DESC LIMIT 1", [t.id]);
  if (!v.rows[0]) throw new AppError(409, "template_unpublished");
  const layout = v.rows[0].layout as Layout;
  return { id: String(t.id), title: String(t.title), versionId: String(v.rows[0].id), version: Number(v.rows[0].version), layout, docType: layout.docType ?? "sozlesme" };
}
const docNo = (base: string, docType: DocType, n: number) => {
  if (docType === "sozlesme") return n > 1 ? `${base}/R${n}` : base;
  return `${base}-${DOC_TYPES.find((d) => d.key === docType)!.prefix}${n}`;
};

export { validTc };

// Sözleşme hazırlanabilecek rezervasyonlar (teklif dışı, iptal edilmemiş).
export interface ContractableReservation { id: string; stage: string; date: string; slot: string; coupleName: string; eventType: string; hall: string; priceTl: number; contractNo: string | null; phone: string | null; hasTc: boolean; hasAddress: boolean; contractId: string | null; contractStatus: ContractStatus | null }
export async function listContractableReservations(db: Db, tenantId: string): Promise<ContractableReservation[]> {
  await gate(db, tenantId);
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<Record<string, unknown>>(
      `SELECT s.id, s.stage, s.session_date::text AS d, s.slot, s.couple_name, s.event_type, s.price_tl::float8 AS price, s.contract_no, s.customer_phone, h.name AS hall,
              (p.tc_no IS NOT NULL) AS has_tc, (COALESCE(p.address, '') <> '') AS has_addr,
              (SELECT c.id FROM customer_contracts c WHERE c.reservation_id = s.id AND c.doc_type = 'sozlesme' AND c.superseded_by IS NULL ORDER BY c.created_at DESC LIMIT 1) AS cid,
              (SELECT c.status FROM customer_contracts c WHERE c.reservation_id = s.id AND c.doc_type = 'sozlesme' AND c.superseded_by IS NULL ORDER BY c.created_at DESC LIMIT 1) AS cst
       FROM venue_sessions s LEFT JOIN venue_halls h ON h.id = s.hall_id LEFT JOIN customer_profiles p ON p.customer_phone = s.customer_phone
       WHERE s.status = 'aktif' AND s.session_date >= current_date - 90
       ORDER BY s.session_date LIMIT 500`);
    return r.rows.map((x) => ({
      id: String(x.id), stage: String(x.stage), date: String(x.d), slot: String(x.slot), coupleName: String(x.couple_name), eventType: eventTypeLabel(String(x.event_type)), hall: x.hall ? String(x.hall) : "",
      priceTl: Number(x.price), contractNo: x.contract_no ? String(x.contract_no) : null, phone: x.customer_phone ? String(x.customer_phone) : null,
      hasTc: Boolean(x.has_tc), hasAddress: Boolean(x.has_addr), contractId: x.cid ? String(x.cid) : null, contractStatus: x.cst && x.cst !== "iptal" ? (x.cst as ContractStatus) : null,
    }));
  });
}

// ---------- Sözleşme ----------
export async function createVenueContract(db: Db, tenantId: string, raw: unknown, actor?: string): Promise<string> {
  await gate(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  const reservationId = typeof b.reservationId === "string" ? b.reservationId : "";
  if (!reservationId) throw new AppError(422, "validation", ["reservationId"]);
  const templateId = typeof b.templateId === "string" && b.templateId ? b.templateId : null;
  // Sözleşme için eksik müşteri bilgisi (T.C. kimlik no, adres) bu adımda müşteri kartına yazılabilir.
  const tc = typeof b.customerTc === "string" ? b.customerTc.replace(/\D/g, "") : "";
  const addr = typeof b.customerAddress === "string" ? b.customerAddress.trim().slice(0, 300) : "";
  if (tc && !validTc(tc)) throw new AppError(422, "validation", ["customerTc"]);
  return withTenant(db, tenantId, async (tx) => {
    await ensureTemplates(tx, tenantId);
    if (tc || addr) {
      const ph = await tx.query<{ p: string | null }>("SELECT customer_phone AS p FROM venue_sessions WHERE id = $1", [reservationId]);
      if (ph.rows[0]?.p) await tx.query(
        "UPDATE customer_profiles SET tc_no = CASE WHEN $2 <> '' THEN $2 ELSE tc_no END, address = CASE WHEN $3 <> '' THEN $3 ELSE address END WHERE customer_phone = $1",
        [ph.rows[0].p, tc, addr]);
    }
    const settings = await readSettings(tx);
    const method: SignMethod = b.signMethod === "islak" || b.signMethod === "dijital" ? b.signMethod : settings.defaultSignMethod;
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`contract-res:${reservationId}`]);
    const res = await tx.query<{ contract_no: string | null; stage: string; event_type: string }>("SELECT contract_no, stage, event_type FROM venue_sessions WHERE id = $1", [reservationId]);
    if (!res.rows[0]) throw new AppError(404, "not_found");
    // Şablon belge türünü belirler; şablon seçilmemişse teklif aşamasında teklif, diğerlerinde sözleşme şablonu seçilir.
    const wanted: DocType = isDocType(b.docType) ? b.docType : res.rows[0].stage === "teklif" ? "teklif" : "sozlesme";
    const tpl = await pickTemplate(tx, templateId, res.rows[0].event_type, wanted);
    // Rezervasyon başına tek açık sözleşme; teklif, protokol ve beyan belgeleri birden çok olabilir.
    if (tpl.docType === "sozlesme") {
      const open = await tx.query("SELECT 1 FROM customer_contracts WHERE reservation_id = $1 AND doc_type = 'sozlesme' AND superseded_by IS NULL AND status <> 'iptal'", [reservationId]);
      if (open.rows.length) throw new AppError(409, "contract_exists");
    }
    let no = res.rows[0].contract_no;
    if (!no) { no = await nextContractNo(tx, tenantId); await tx.query("UPDATE venue_sessions SET contract_no = $2 WHERE id = $1", [reservationId, no]); }
    const prev = await tx.query<{ n: number }>("SELECT COALESCE(max(revision_no), 0)::int AS n FROM customer_contracts WHERE reservation_id = $1 AND doc_type = $2", [reservationId, tpl.docType]);
    const revision = prev.rows[0].n + 1;
    const fullNo = docNo(no, tpl.docType, revision);
    const { snapshot, phone } = await buildSnapshot(tx, tenantId, reservationId, fullNo, revision, tpl.docType);
    const doc = renderDoc(tpl.layout, snapshot);
    const id = randomUUID();
    await tx.query(
      `INSERT INTO customer_contracts (id, tenant_id, customer_phone, template_id, title, body, status, kind, contract_no, reservation_id, template_version_id, template_version, template_title,
         snapshot, content_hash, sign_method, revision_no, doc_type)
       VALUES ($1, $2, $3, $4, $5, $6, 'taslak', 'salon', $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
      [id, tenantId, phone, tpl.id, doc.title.slice(0, 120).padEnd(2, "."), docText(doc).slice(0, 20000) || "-", fullNo, reservationId, tpl.versionId, tpl.version, tpl.title,
        JSON.stringify(snapshot), contentHash(tpl.layout, snapshot), method, revision, tpl.docType],
    );
    await event(tx, tenantId, id, "olusturuldu", actor ?? null, { template: tpl.title, version: tpl.version, signMethod: method });
    await audit(tx, tenantId, actor, "contract.create", id, { reservationId, templateVersion: tpl.version });
    return id;
  });
}

async function loadRow(tx: Queryable, id: string): Promise<Record<string, unknown>> {
  const r = await tx.query<Record<string, unknown>>("SELECT * FROM customer_contracts WHERE id = $1 AND kind = 'salon' FOR UPDATE", [id]);
  if (!r.rows[0]) throw new AppError(404, "not_found");
  return r.rows[0];
}
async function layoutOf(tx: Queryable, row: Record<string, unknown>): Promise<Layout> {
  const v = await tx.query<{ layout: Layout }>("SELECT layout FROM contract_template_versions WHERE id = $1", [row.template_version_id]);
  if (!v.rows[0]) throw new AppError(409, "template_missing");
  return v.rows[0].layout;
}
async function sigsOf(tx: Queryable, id: string) {
  const r = await tx.query<Record<string, unknown>>("SELECT party, signer_name, image, signed_at, ip, user_agent, content_hash FROM contract_signatures WHERE contract_id = $1 ORDER BY signed_at", [id]);
  return r.rows.map((x) => ({ party: x.party as "isletme" | "musteri", name: String(x.signer_name), image: String(x.image), signedAt: new Date(x.signed_at as string).toISOString(), ip: x.ip ? String(x.ip) : null, userAgent: x.user_agent ? String(x.user_agent) : null, contentHash: String(x.content_hash) }));
}

// Taslakta veriler (rezervasyon, ödemeler, müşteri) ve şablonun son sürümü yeniden alınır.
export async function refreshVenueContract(db: Db, tenantId: string, id: string, raw: unknown, actor?: string): Promise<void> {
  await gate(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  await withTenant(db, tenantId, async (tx) => {
    const row = await loadRow(tx, id);
    if (row.status !== "taslak") throw new AppError(409, "locked");
    if (!row.reservation_id) throw new AppError(409, "no_reservation");
    const docType = (isDocType(row.doc_type) ? row.doc_type : "sozlesme") as DocType;
    const { snapshot, eventType } = await buildSnapshot(tx, tenantId, String(row.reservation_id), String(row.contract_no), Number(row.revision_no), docType);
    const tpl = await pickTemplate(tx, typeof b.templateId === "string" && b.templateId ? b.templateId : String(row.template_id ?? "") || null, eventType, docType);
    if (tpl.docType !== docType) throw new AppError(422, "validation", ["templateId"]); // belge türü değişmez
    const method: SignMethod = b.signMethod === "islak" || b.signMethod === "dijital" ? b.signMethod : (row.sign_method as SignMethod);
    const doc = renderDoc(tpl.layout, snapshot);
    await tx.query(
      `UPDATE customer_contracts SET template_id = $2, template_version_id = $3, template_version = $4, template_title = $5, snapshot = $6, content_hash = $7, title = $8, body = $9,
         sign_method = $10, updated_at = now() WHERE id = $1`,
      [id, tpl.id, tpl.versionId, tpl.version, tpl.title, JSON.stringify(snapshot), contentHash(tpl.layout, snapshot), doc.title.slice(0, 120).padEnd(2, "."), docText(doc).slice(0, 20000) || "-", method],
    );
    await event(tx, tenantId, id, "guncellendi", actor ?? null, { version: tpl.version, signMethod: method });
  });
}

// İmzaya gönder: içerik kilitlenir. Dijitalde süreli, tahmin edilemez bağlantı üretilir (yalnızca özeti saklanır).
// Yeniden gönderim yeni bağlantı üretir; eskisi geçersiz olur.
export async function sendVenueContract(db: Db, tenantId: string, id: string, actor?: string): Promise<{ token: string | null; expiresAt: string | null }> {
  await gate(db, tenantId);
  return withTenant(db, tenantId, async (tx) => {
    const row = await loadRow(tx, id);
    const st = row.status as ContractStatus;
    if (!["taslak", "imza_bekliyor", "kismen_imzalandi"].includes(st)) throw new AppError(409, "locked");
    if (row.superseded_by) throw new AppError(409, "superseded");
    const settings = await readSettings(tx);
    let token: string | null = null, expiresAt: string | null = null;
    if (row.sign_method === "dijital") {
      const signed = await tx.query("SELECT 1 FROM contract_signatures WHERE contract_id = $1 AND party = 'musteri'", [id]);
      if (signed.rows.length) throw new AppError(409, "customer_signed");
      token = randomBytes(32).toString("base64url");
      expiresAt = new Date(Date.now() + settings.linkDays * 86400000).toISOString();
    }
    await tx.query(
      `UPDATE customer_contracts SET status = CASE WHEN status = 'taslak' THEN 'imza_bekliyor' ELSE status END, sign_token_hash = $2, sign_expires_at = $3, sent_at = now(), updated_at = now() WHERE id = $1`,
      [id, token ? tokenHash(token) : null, expiresAt],
    );
    await event(tx, tenantId, id, st === "taslak" ? "imzaya_gonderildi" : "baglanti_yenilendi", actor ?? null, { method: row.sign_method, expiresAt });
    await audit(tx, tenantId, actor, "contract.send", id, { method: row.sign_method });
    return { token, expiresAt };
  });
}

async function finishIfComplete(tx: Queryable, tenantId: string, id: string): Promise<void> {
  const row = await loadRow(tx, id);
  const sigs = await sigsOf(tx, id);
  const parties = new Set(sigs.map((s) => s.party));
  const both = parties.has("isletme") && parties.has("musteri");
  if (!both) {
    if (parties.size) await tx.query("UPDATE customer_contracts SET status = 'kismen_imzalandi', updated_at = now() WHERE id = $1", [id]);
    return;
  }
  const layout = await layoutOf(tx, row);
  const settings = await readSettings(tx);
  const doc = renderDoc(layout, row.snapshot as Snapshot, sigs);
  const hash = String(row.content_hash);
  const bytes = await contractPdf(doc, { headerText: settings.headerText, footerText: settings.footerText, pageNumbers: settings.pageNumbers, hash });
  await tx.query(
    "INSERT INTO contract_documents (id, tenant_id, contract_id, kind, file_name, mime, bytes, size, sha256) VALUES ($1, $2, $3, 'imzali_pdf', $4, 'application/pdf', $5, $6, $7)",
    [randomUUID(), tenantId, id, `Sozlesme-${String(row.contract_no).replace(/[^\w-]/g, "-")}-imzali.pdf`, Buffer.from(bytes), bytes.length, sha(bytes)],
  );
  await tx.query("UPDATE customer_contracts SET status = 'imzalandi', signed_at = now(), sign_token_hash = NULL, updated_at = now() WHERE id = $1", [id]);
  await event(tx, tenantId, id, "imzalandi", null, { pdfSha256: sha(bytes) });
}

// İşletme yetkilisinin imzası (panel).
export async function signAsBusiness(db: Db, tenantId: string, id: string, raw: unknown, userId: string, ip: string | null, ua: string | null): Promise<void> {
  await gate(db, tenantId);
  const sig = canvasSignature.parse(raw);
  await withTenant(db, tenantId, async (tx) => {
    const row = await loadRow(tx, id);
    if (row.sign_method !== "dijital" || !["imza_bekliyor", "kismen_imzalandi"].includes(String(row.status))) throw new AppError(409, "not_signable");
    try {
      await tx.query(
        "INSERT INTO contract_signatures (id, tenant_id, contract_id, party, signer_name, image, consent, ip, user_agent, content_hash, signed_by_user) VALUES ($1, $2, $3, 'isletme', $4, $5, $6, $7, $8, $9, $10)",
        [randomUUID(), tenantId, id, sig.name, sig.image, CONSENT_TEXT, ip, ua?.slice(0, 300) ?? null, row.content_hash, userId],
      );
    } catch (e) { if ((e as { code?: string }).code === "23505") throw new AppError(409, "already_signed"); throw e; }
    await event(tx, tenantId, id, "isletme_imzaladi", userId, { name: sig.name, ip });
    await finishIfComplete(tx, tenantId, id);
  });
}

// ---------- Müşteri imza bağlantısı (oturumsuz) ----------
// Bağlantı: /imza/<işletme>/<anahtar>. Anahtarın yalnızca özeti saklanır; sorgu işletme izolasyonu içinde yapılır.
async function byToken(db: Db, tenantId: string, token: string): Promise<{ tenantId: string; id: string } | null> {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token) || !/^[a-z0-9-]{1,80}$/.test(tenantId)) return null;
  const r = await withTenant(db, tenantId, (tx) => tx.query<{ id: string; exp: string }>(
    "SELECT id, sign_expires_at AS exp FROM customer_contracts WHERE sign_token_hash = $1 AND kind = 'salon'", [tokenHash(token)]));
  const x = r.rows[0];
  if (!x || !x.exp || new Date(x.exp).getTime() < Date.now()) return null;
  return { tenantId, id: x.id };
}
export async function getForSigning(db: Db, tenantId: string, token: string): Promise<{ doc: RDoc; no: string; status: ContractStatus; customerSigned: boolean; businessName: string; expiresAt: string; contentHash: string } | null> {
  const ref = await byToken(db, tenantId, token);
  if (!ref) return null;
  return withTenant(db, ref.tenantId, async (tx) => {
    const row = await loadRow(tx, ref.id);
    if (!["imza_bekliyor", "kismen_imzalandi"].includes(String(row.status))) return null;
    const sigs = await sigsOf(tx, ref.id);
    const doc = renderDoc(await layoutOf(tx, row), row.snapshot as Snapshot, sigs);
    return { doc, no: String(row.contract_no), status: row.status as ContractStatus, customerSigned: sigs.some((s) => s.party === "musteri"), businessName: (row.snapshot as Snapshot).business.name, expiresAt: new Date(row.sign_expires_at as string).toISOString(), contentHash: String(row.content_hash) };
  });
}
export async function signAsCustomer(db: Db, tenantId: string, token: string, raw: unknown, ip: string | null, ua: string | null): Promise<void> {
  const ref = await byToken(db, tenantId, token);
  if (!ref) throw new AppError(404, "not_found");
  const sig = canvasSignature.parse(raw);
  const b = (raw ?? {}) as Record<string, unknown>;
  if (b.consent !== true) throw new AppError(422, "validation", ["consent"]);
  await withTenant(db, ref.tenantId, async (tx) => {
    const row = await loadRow(tx, ref.id);
    if (!["imza_bekliyor", "kismen_imzalandi"].includes(String(row.status))) throw new AppError(409, "not_signable");
    // İstemcinin gördüğü içerik özeti kayıttakiyle aynı olmalı.
    if (typeof b.contentHash !== "string" || b.contentHash !== row.content_hash) throw new AppError(409, "content_changed");
    try {
      await tx.query(
        "INSERT INTO contract_signatures (id, tenant_id, contract_id, party, signer_name, image, consent, ip, user_agent, content_hash) VALUES ($1, $2, $3, 'musteri', $4, $5, $6, $7, $8, $9)",
        [randomUUID(), ref.tenantId, ref.id, sig.name, sig.image, CONSENT_TEXT, ip, ua?.slice(0, 300) ?? null, row.content_hash],
      );
    } catch (e) { if ((e as { code?: string }).code === "23505") throw new AppError(409, "already_signed"); throw e; }
    await event(tx, ref.tenantId, ref.id, "musteri_imzaladi", null, { name: sig.name, ip });
    await finishIfComplete(tx, ref.tenantId, ref.id);
  });
}
export async function signingPdf(db: Db, tenantId: string, token: string): Promise<{ bytes: Uint8Array; name: string } | null> {
  const ref = await byToken(db, tenantId, token);
  if (!ref) return null;
  return contractPdfFor(db, ref.tenantId, ref.id, true);
}

// ---------- Islak imza: taranmış belge ----------
const MAX_SCAN = 3 * 1024 * 1024;
export async function uploadWetScan(db: Db, tenantId: string, id: string, raw: unknown, actor?: string): Promise<void> {
  await gate(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  const m = typeof b.dataUrl === "string" ? /^data:(application\/pdf|image\/jpeg|image\/png);base64,([A-Za-z0-9+/=]+)$/.exec(b.dataUrl) : null;
  if (!m) throw new AppError(422, "validation", ["file"]);
  const bytes = Buffer.from(m[2], "base64");
  if (bytes.length < 100 || bytes.length > MAX_SCAN) throw new AppError(422, "validation", ["size"]);
  // Dosya imzası türüyle uyuşmalı.
  const magic = m[1] === "application/pdf" ? bytes.subarray(0, 4).toString("latin1") === "%PDF" : m[1] === "image/png" ? bytes[0] === 0x89 && bytes[1] === 0x50 : bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!magic) throw new AppError(422, "validation", ["file"]);
  const name = (typeof b.fileName === "string" ? b.fileName : "tarama").replace(/[^\w.-]/g, "_").slice(0, 100) || "tarama";
  await withTenant(db, tenantId, async (tx) => {
    const row = await loadRow(tx, id);
    if (row.sign_method !== "islak" || !["imza_bekliyor", "imzalandi"].includes(String(row.status))) throw new AppError(409, "not_signable");
    await tx.query(
      "INSERT INTO contract_documents (id, tenant_id, contract_id, kind, file_name, mime, bytes, size, sha256, created_by) VALUES ($1, $2, $3, 'islak_tarama', $4, $5, $6, $7, $8, $9)",
      [randomUUID(), tenantId, id, name, m[1], bytes, bytes.length, sha(bytes), actor ?? null],
    );
    await tx.query("UPDATE customer_contracts SET status = 'imzalandi', signed_at = COALESCE(signed_at, now()), updated_at = now() WHERE id = $1", [id]);
    await event(tx, tenantId, id, "islak_belge_yuklendi", actor ?? null, { fileName: name, size: bytes.length, sha256: sha(bytes) });
    await audit(tx, tenantId, actor, "contract.wet_upload", id, { size: bytes.length });
  });
}

// ---------- Durum ----------
export async function cancelVenueContract(db: Db, tenantId: string, id: string, raw: unknown, actor?: string): Promise<void> {
  await gate(db, tenantId);
  const reason = typeof (raw as Record<string, unknown> | null)?.reason === "string" ? String((raw as Record<string, unknown>).reason).trim().slice(0, 300) : "";
  if (reason.length < 3) throw new AppError(422, "validation", ["reason"]);
  await withTenant(db, tenantId, async (tx) => {
    const row = await loadRow(tx, id);
    if (["iptal", "tamamlandi"].includes(String(row.status))) throw new AppError(409, "locked");
    await tx.query("UPDATE customer_contracts SET status = 'iptal', cancelled_at = now(), cancel_reason = $2, sign_token_hash = NULL, updated_at = now() WHERE id = $1", [id, reason]);
    await event(tx, tenantId, id, "iptal_edildi", actor ?? null, { reason });
    await audit(tx, tenantId, actor, "contract.cancel", id, { reason });
  });
}
export async function completeVenueContract(db: Db, tenantId: string, id: string, actor?: string): Promise<void> {
  await gate(db, tenantId);
  await withTenant(db, tenantId, async (tx) => {
    const row = await loadRow(tx, id);
    if (row.status !== "imzalandi") throw new AppError(409, "not_signed");
    await tx.query("UPDATE customer_contracts SET status = 'tamamlandi', completed_at = now(), updated_at = now() WHERE id = $1", [id]);
    await event(tx, tenantId, id, "tamamlandi", actor ?? null);
  });
}
// Revizyon: aynı rezervasyon için güncel verilerle yeni taslak. İmzalanmamış eski sürüm iptal edilir; imzalı olan olduğu gibi kalır.
export async function reviseVenueContract(db: Db, tenantId: string, id: string, actor?: string): Promise<string> {
  await gate(db, tenantId);
  const old = await withTenant(db, tenantId, async (tx) => {
    const row = await loadRow(tx, id);
    if (row.status === "taslak") throw new AppError(409, "is_draft");
    if (row.superseded_by) throw new AppError(409, "superseded");
    if (!row.reservation_id) throw new AppError(409, "no_reservation");
    if (["imza_bekliyor", "kismen_imzalandi"].includes(String(row.status))) {
      await tx.query("UPDATE customer_contracts SET status = 'iptal', cancelled_at = now(), cancel_reason = 'Revize edildi', sign_token_hash = NULL WHERE id = $1", [id]);
    }
    // Yeni kayıt açılabilsin diye eski kayıt "yerine geçildi" olarak işaretlenir (aşağıda yeni kimlikle güncellenir).
    await tx.query("UPDATE customer_contracts SET superseded_by = 'pending' WHERE id = $1", [id]);
    return { reservationId: String(row.reservation_id), templateId: row.template_id ? String(row.template_id) : null, method: String(row.sign_method), docType: String(row.doc_type) };
  });
  try {
    const nid = await createVenueContract(db, tenantId, { reservationId: old.reservationId, templateId: old.templateId ?? undefined, signMethod: old.method, docType: old.docType }, actor);
    await withTenant(db, tenantId, async (tx) => {
      await tx.query("UPDATE customer_contracts SET superseded_by = $2 WHERE id = $1", [id, nid]);
      await tx.query("UPDATE customer_contracts SET revision_of = $2 WHERE id = $1", [nid, id]);
      await event(tx, tenantId, id, "revize_edildi", actor ?? null, { newId: nid });
    });
    return nid;
  } catch (e) {
    await withTenant(db, tenantId, (tx) => tx.query("UPDATE customer_contracts SET superseded_by = NULL WHERE id = $1 AND superseded_by = 'pending'", [id]));
    throw e;
  }
}

// ---------- Listeleme ve ayrıntı ----------
export interface ContractFilter { from?: string; to?: string; q?: string; eventType?: string; sign?: string; status?: string; reservationId?: string; docType?: string }
export async function listVenueContracts(db: Db, tenantId: string, f: ContractFilter = {}): Promise<ContractListRow[]> {
  await gate(db, tenantId);
  const d = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<Record<string, unknown>>(
      `SELECT c.id, c.contract_no, c.customer_phone, c.snapshot, c.sign_method, c.status, c.created_at, c.reservation_id, c.revision_no, c.superseded_by, c.sign_expires_at, c.sent_at, c.doc_type,
              COALESCE((SELECT array_agg(party) FROM contract_signatures s WHERE s.contract_id = c.id), '{}') AS parties
       FROM customer_contracts c
       WHERE c.kind = 'salon'
         AND ($1::date IS NULL OR (c.snapshot->'event'->>'date')::date >= $1) AND ($2::date IS NULL OR (c.snapshot->'event'->>'date')::date <= $2)
         AND ($3::text IS NULL OR c.snapshot->'customer'->>'name' ILIKE '%' || $3 || '%' OR c.customer_phone LIKE '%' || regexp_replace($3, '\\D', '', 'g') || '%' OR c.contract_no ILIKE '%' || $3 || '%')
         AND ($4::text IS NULL OR c.snapshot->'event'->>'type' = $4)
         AND ($5::text IS NULL OR ($5 = 'bekliyor' AND c.status IN ('imza_bekliyor', 'kismen_imzalandi')) OR ($5 = 'imzali' AND c.status IN ('imzalandi', 'tamamlandi')) OR ($5 = 'dijital' AND c.sign_method = 'dijital') OR ($5 = 'islak' AND c.sign_method = 'islak'))
         AND ($6::text IS NULL OR c.status = $6)
         AND ($7::text IS NULL OR c.reservation_id = $7)
         AND ($8::text IS NULL OR c.doc_type = $8)
       ORDER BY c.created_at DESC LIMIT 300`,
      [d(f.from), d(f.to), f.q?.trim() ? f.q.trim().slice(0, 60) : null, f.eventType || null, f.sign || null, f.status || null, f.reservationId || null, isDocType(f.docType) ? f.docType : null],
    );
    return r.rows.map(toListRow);
  });
}
function toListRow(x: Record<string, unknown>): ContractListRow {
  const s = x.snapshot as Snapshot;
  return {
    id: String(x.id), no: String(x.contract_no ?? ""), customerName: s?.customer.name ?? "", customerPhone: String(x.customer_phone), eventType: s?.event.typeLabel ?? "",
    eventDate: s?.event.date ?? null, totalTl: r2(s?.finance.totalTl ?? 0), signMethod: x.sign_method as SignMethod, status: x.status as ContractStatus,
    createdAt: new Date(x.created_at as string).toISOString(), reservationId: x.reservation_id ? String(x.reservation_id) : null, revisionNo: Number(x.revision_no),
    superseded: Boolean(x.superseded_by), signExpiresAt: x.sign_expires_at ? new Date(x.sign_expires_at as string).toISOString() : null,
    sentAt: x.sent_at ? new Date(x.sent_at as string).toISOString() : null, signedParties: (x.parties as string[]) ?? [],
    docType: isDocType(x.doc_type) ? x.doc_type : "sozlesme",
  };
}

export async function getVenueContract(db: Db, tenantId: string, id: string): Promise<ContractDetail> {
  await gate(db, tenantId);
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<Record<string, unknown>>(
      "SELECT c.*, COALESCE((SELECT array_agg(party) FROM contract_signatures s WHERE s.contract_id = c.id), '{}') AS parties FROM customer_contracts c WHERE c.id = $1 AND c.kind = 'salon'", [id]);
    const row = r.rows[0];
    if (!row) throw new AppError(404, "not_found");
    const sigs = await sigsOf(tx, id);
    const doc = renderDoc(await layoutOf(tx, row), row.snapshot as Snapshot, sigs);
    const docs = await tx.query<Record<string, unknown>>("SELECT id, kind, file_name, mime, size, sha256, created_at FROM contract_documents WHERE contract_id = $1 ORDER BY created_at", [id]);
    const ev = await tx.query<Record<string, unknown>>("SELECT action, actor, detail, created_at FROM contract_events WHERE contract_id = $1 ORDER BY created_at", [id]);
    const revs = row.reservation_id
      ? await tx.query<Record<string, unknown>>("SELECT id, contract_no, revision_no, status FROM customer_contracts WHERE reservation_id = $1 AND kind = 'salon' ORDER BY revision_no", [row.reservation_id])
      : { rows: [] as Array<Record<string, unknown>> };
    const snap = row.snapshot as Snapshot;
    return {
      ...toListRow(row), title: String(row.title), templateTitle: String(row.template_title), templateVersion: row.template_version === null ? null : Number(row.template_version),
      snapshot: { ...snap, customer: { ...snap.customer, tc: maskTc(snap.customer.tc) } }, contentHash: row.content_hash ? String(row.content_hash) : null, doc,
      signatures: sigs.map(({ image: _i, ...s }) => s),
      documents: docs.rows.map((d) => ({ id: String(d.id), kind: String(d.kind), fileName: String(d.file_name), mime: String(d.mime), size: Number(d.size), sha256: String(d.sha256), createdAt: new Date(d.created_at as string).toISOString() })),
      events: ev.rows.map((e) => ({ action: String(e.action), actor: e.actor ? String(e.actor) : null, detail: (e.detail as Record<string, unknown>) ?? {}, createdAt: new Date(e.created_at as string).toISOString() })),
      revisions: revs.rows.map((v) => ({ id: String(v.id), no: String(v.contract_no), revisionNo: Number(v.revision_no), status: v.status as ContractStatus })),
      revisionOf: row.revision_of ? String(row.revision_of) : null, supersededBy: row.superseded_by ? String(row.superseded_by) : null, cancelReason: String(row.cancel_reason ?? ""),
    };
  });
}

// PDF: imzalanmışsa saklanan imzalı belge, değilse güncel (imzasız / kısmen imzalı) çıktı.
export async function contractPdfFor(db: Db, tenantId: string, id: string, forSigner = false): Promise<{ bytes: Uint8Array; name: string }> {
  return withTenant(db, tenantId, async (tx) => {
    const row = await loadRow(tx, id);
    const stored = await tx.query<{ bytes: Buffer; file_name: string }>("SELECT bytes, file_name FROM contract_documents WHERE contract_id = $1 AND kind = 'imzali_pdf' ORDER BY created_at DESC LIMIT 1", [id]);
    if (stored.rows[0]) return { bytes: new Uint8Array(stored.rows[0].bytes), name: stored.rows[0].file_name };
    const settings = await readSettings(tx);
    const doc = renderDoc(await layoutOf(tx, row), row.snapshot as Snapshot, await sigsOf(tx, id));
    const watermark = row.status === "taslak" ? "TASLAK" : row.status === "iptal" ? "İPTAL" : null;
    const bytes = await contractPdf(doc, { headerText: settings.headerText, footerText: settings.footerText, pageNumbers: settings.pageNumbers, hash: forSigner || row.status !== "taslak" ? String(row.content_hash) : null, watermark });
    return { bytes, name: `Sozlesme-${String(row.contract_no).replace(/[^\w-]/g, "-")}.pdf` };
  });
}
export async function contractDocument(db: Db, tenantId: string, id: string, docId: string): Promise<{ bytes: Uint8Array; name: string; mime: string }> {
  await gate(db, tenantId);
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<{ bytes: Buffer; file_name: string; mime: string }>("SELECT bytes, file_name, mime FROM contract_documents WHERE id = $1 AND contract_id = $2", [docId, id]);
    if (!r.rows[0]) throw new AppError(404, "not_found");
    return { bytes: new Uint8Array(r.rows[0].bytes), name: r.rows[0].file_name, mime: r.rows[0].mime };
  });
}

// Rezervasyonun güncel sözleşmesi (rezervasyon ekranı için).
export async function reservationContract(db: Db, tenantId: string, reservationId: string): Promise<{ id: string; no: string; status: ContractStatus } | null> {
  const r = await withTenant(db, tenantId, (tx) => tx.query<Record<string, unknown>>(
    "SELECT id, contract_no, status FROM customer_contracts WHERE kind = 'salon' AND doc_type = 'sozlesme' AND reservation_id = $1 AND superseded_by IS NULL ORDER BY created_at DESC LIMIT 1", [reservationId]));
  const x = r.rows[0];
  return x ? { id: String(x.id), no: String(x.contract_no), status: x.status as ContractStatus } : null;
}

// Hazır madde kütüphanesi + işletmenin kendi maddeleri.
export async function clauseLibrary(db: Db, tenantId: string): Promise<Array<{ id: string | null; category: string; title: string; body: string }>> {
  const own = await listClauses(db, tenantId);
  return [...own.map((c) => ({ ...c, category: c.category || "Benim maddelerim" })), ...CLAUSE_LIBRARY.map((c) => ({ id: null, ...c }))];
}
