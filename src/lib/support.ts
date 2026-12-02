import { randomUUID } from "node:crypto";
import { Db, withTenant } from "./db";
import { AppError } from "./errors";
import { adminAudit, withAdmin, type Actor } from "./admin-audit";

// Destek talepleri: işletme ekibi panelden açar ve yazışır; platform yöneticisi yanıtlar ve durumunu değiştirir.

export const CATEGORIES = { genel: "Genel", teknik: "Teknik sorun", odeme: "Ödeme / üyelik", oneri: "Öneri" } as const;
export const PRIORITIES = { dusuk: "Düşük", normal: "Normal", yuksek: "Yüksek" } as const;
export const TICKET_STATUS = { open: "Açık", answered: "Yanıtlandı", waiting: "Yanıt bekliyor", closed: "Kapatıldı" } as const;
export type TicketStatus = keyof typeof TICKET_STATUS;

export interface Ticket { id: string; tenantId: string; tenantName?: string; userEmail: string; subject: string; category: string; priority: string; status: TicketStatus; messageCount: number; updatedAt: string; createdAt: string }
export interface TicketMessage { id: string; fromAdmin: boolean; authorEmail: string; body: string; createdAt: string }

const toTicket = (x: Record<string, unknown>): Ticket => ({
  id: String(x.id), tenantId: String(x.tenant_id), tenantName: x.tenant_name ? String(x.tenant_name) : undefined, userEmail: String(x.user_email), subject: String(x.subject),
  category: String(x.category), priority: String(x.priority), status: x.status as TicketStatus, messageCount: Number(x.message_count ?? 0),
  updatedAt: new Date(x.updated_at as string).toISOString(), createdAt: new Date(x.created_at as string).toISOString(),
});
const toMsg = (x: Record<string, unknown>): TicketMessage => ({ id: String(x.id), fromAdmin: Boolean(x.from_admin), authorEmail: String(x.author_email), body: String(x.body), createdAt: new Date(x.created_at as string).toISOString() });
const body = (v: unknown) => { const t = typeof v === "string" ? v.trim() : ""; if (t.length < 2 || t.length > 4000) throw new AppError(422, "validation", ["body"]); return t; };

// ---------- İşletme tarafı ----------
export async function listTenantTickets(db: Db, tenantId: string): Promise<Ticket[]> {
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<Record<string, unknown>>("SELECT t.*, (SELECT count(*)::int FROM support_messages m WHERE m.ticket_id = t.id) AS message_count FROM support_tickets t ORDER BY t.updated_at DESC LIMIT 200");
    return r.rows.map(toTicket);
  });
}

export async function createTicket(db: Db, tenantId: string, user: { id: string; email: string }, raw: unknown): Promise<string> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const subject = typeof b.subject === "string" ? b.subject.trim() : "";
  const bad: string[] = [];
  if (subject.length < 3 || subject.length > 150) bad.push("subject");
  const category = typeof b.category === "string" && b.category in CATEGORIES ? b.category : "genel";
  const priority = typeof b.priority === "string" && b.priority in PRIORITIES ? b.priority : "normal";
  if (bad.length) throw new AppError(422, "validation", bad);
  const text = body(b.body);
  const id = randomUUID();
  await withTenant(db, tenantId, async (tx) => {
    const open = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM support_tickets WHERE status <> 'closed'");
    if (Number(open.rows[0].n) >= 20) throw new AppError(429, "too_many_open");
    await tx.query("INSERT INTO support_tickets (id, tenant_id, user_id, user_email, subject, category, priority) VALUES ($1, $2, $3, $4, $5, $6, $7)", [id, tenantId, user.id, user.email, subject, category, priority]);
    await tx.query("INSERT INTO support_messages (id, ticket_id, tenant_id, from_admin, author_email, body) VALUES ($1, $2, $3, false, $4, $5)", [randomUUID(), id, tenantId, user.email, text]);
  });
  return id;
}

export async function getTenantTicket(db: Db, tenantId: string, id: string): Promise<{ ticket: Ticket; messages: TicketMessage[] }> {
  return withTenant(db, tenantId, async (tx) => {
    const t = await tx.query<Record<string, unknown>>("SELECT * FROM support_tickets WHERE id = $1", [id]);
    if (!t.rows.length) throw new AppError(404, "not_found");
    const m = await tx.query<Record<string, unknown>>("SELECT * FROM support_messages WHERE ticket_id = $1 ORDER BY created_at", [id]);
    return { ticket: toTicket(t.rows[0]), messages: m.rows.map(toMsg) };
  });
}

export async function tenantReply(db: Db, tenantId: string, user: { email: string }, id: string, raw: unknown): Promise<void> {
  const b = (raw ?? {}) as Record<string, unknown>;
  await withTenant(db, tenantId, async (tx) => {
    const t = await tx.query<{ status: string }>("SELECT status FROM support_tickets WHERE id = $1 FOR UPDATE", [id]);
    if (!t.rows.length) throw new AppError(404, "not_found");
    if (b.close === true) { await tx.query("UPDATE support_tickets SET status = 'closed', updated_at = now() WHERE id = $1", [id]); return; }
    const text = body(b.body);
    await tx.query("INSERT INTO support_messages (id, ticket_id, tenant_id, from_admin, author_email, body) VALUES ($1, $2, $3, false, $4, $5)", [randomUUID(), id, tenantId, user.email, text]);
    await tx.query("UPDATE support_tickets SET status = 'open', updated_at = now() WHERE id = $1", [id]);
  });
}

// ---------- Yönetici tarafı ----------
export async function listAllTickets(db: Db, status?: string): Promise<Ticket[]> {
  return withAdmin(db, async (tx) => {
    const r = await tx.query<Record<string, unknown>>(
      `SELECT t.*, n.name AS tenant_name, (SELECT count(*)::int FROM support_messages m WHERE m.ticket_id = t.id) AS message_count
       FROM support_tickets t JOIN tenants n ON n.id = t.tenant_id WHERE ($1::text IS NULL OR t.status = $1)
       ORDER BY (t.status = 'open') DESC, t.updated_at DESC LIMIT 500`,
      [status || null],
    );
    return r.rows.map(toTicket);
  });
}

export async function getAdminTicket(db: Db, id: string): Promise<{ ticket: Ticket; messages: TicketMessage[] }> {
  return withAdmin(db, async (tx) => {
    const t = await tx.query<Record<string, unknown>>("SELECT t.*, n.name AS tenant_name FROM support_tickets t JOIN tenants n ON n.id = t.tenant_id WHERE t.id = $1", [id]);
    if (!t.rows.length) throw new AppError(404, "not_found");
    const m = await tx.query<Record<string, unknown>>("SELECT * FROM support_messages WHERE ticket_id = $1 ORDER BY created_at", [id]);
    return { ticket: toTicket(t.rows[0]), messages: m.rows.map(toMsg) };
  });
}

// Yanıt ve/veya durum değişikliği. Yanıt verilirse durum "yanıtlandı" olur (aksi istenmedikçe).
export async function adminTicketAction(db: Db, actor: Actor, id: string, raw: unknown): Promise<void> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const status = b.status === undefined ? undefined : String(b.status);
  if (status !== undefined && !(status in TICKET_STATUS)) throw new AppError(422, "validation", ["status"]);
  const text = b.body === undefined || b.body === "" ? null : body(b.body);
  if (!text && !status) throw new AppError(422, "validation", ["body"]);
  await withAdmin(db, async (tx) => {
    const t = await tx.query<{ status: string; tenant_id: string; subject: string }>("SELECT status, tenant_id, subject FROM support_tickets WHERE id = $1 FOR UPDATE", [id]);
    if (!t.rows.length) throw new AppError(404, "not_found");
    const next = status ?? (text ? "answered" : t.rows[0].status);
    if (text) await tx.query("INSERT INTO support_messages (id, ticket_id, tenant_id, from_admin, author_email, body) VALUES ($1, $2, $3, true, $4, $5)", [randomUUID(), id, t.rows[0].tenant_id, actor.email, text]);
    await tx.query("UPDATE support_tickets SET status = $2, updated_at = now() WHERE id = $1", [id, next]);
    await adminAudit(tx, actor, text ? "ticket.reply" : "ticket.status", "ticket", id, t.rows[0].subject, { status: t.rows[0].status }, { status: next, ...(text ? { reply: `${text.length} karakter` } : {}) });
  });
}
