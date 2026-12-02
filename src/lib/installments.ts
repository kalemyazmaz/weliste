import { randomUUID } from "node:crypto";
import { Db, withTenant } from "./db";
import { AppError } from "./errors";
import { audit } from "./service";
import { ALL_SCOPE, Scope } from "./scope";
import { visibleTo } from "./customers";

// Müşteri taksit planı. Dilimler elle işaretlenmez: müşterinin kasaya giren ödemelerinin toplamı
// (ledger_entries, kind = 'gelir', customer_phone) vadesi en eski dilimden başlayarak sırayla dağıtılır.

export type InstallmentStatus = "odendi" | "kismi" | "bekliyor" | "gecikti";
export interface Installment { id: string; title: string; dueDate: string; amountTl: number; paidTl: number; status: InstallmentStatus }
export interface InstallmentPlan {
  items: Installment[];
  totalTl: number;      // plan toplamı
  coveredTl: number;    // dilimlere dağıtılan ödeme
  receivedTl: number;   // müşterinin kasaya giren toplam ödemesi
  remainingTl: number;  // plan kalanı
  nextDue: Installment | null;
  lastPayment: { at: string; amountTl: number; method: string } | null;
}

const round = (n: number) => Math.round(n * 100) / 100;
const MAX_ITEMS = 24;
const todayIst = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());

// Saf hesap (testlerde de kullanılır): ödemeleri vade sırasıyla dilimlere dağıtır.
export function allocate(rows: Array<{ id: string; title: string; dueDate: string; amountTl: number }>, receivedTl: number, today = todayIst()): Installment[] {
  let left = Math.max(0, round(receivedTl));
  return [...rows].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((r) => {
    const paidTl = round(Math.min(left, r.amountTl));
    left = round(left - paidTl);
    const status: InstallmentStatus = paidTl >= r.amountTl ? "odendi" : paidTl > 0 ? "kismi" : r.dueDate < today ? "gecikti" : "bekliyor";
    return { ...r, paidTl, status: status === "kismi" && r.dueDate < today ? "gecikti" : status };
  });
}

export async function getInstallmentPlan(db: Db, tenantId: string, phone: string, scope: Scope = ALL_SCOPE): Promise<InstallmentPlan | null> {
  if (!/^\d{10,15}$/.test(phone)) return null;
  return withTenant(db, tenantId, async (tx) => {
    if (!(await visibleTo(tx, phone, scope))) return null;
    const r = await tx.query<{ id: string; title: string; due: string; amount: string }>(
      "SELECT id, title, due_date::text AS due, amount_tl::text AS amount FROM customer_installments WHERE customer_phone = $1 ORDER BY due_date, created_at",
      [phone],
    );
    const sum = await tx.query<{ t: string }>("SELECT COALESCE(sum(amount_tl), 0)::text AS t FROM ledger_entries WHERE kind = 'gelir' AND customer_phone = $1", [phone]);
    const last = await tx.query<{ at: string; amount: string; method: string }>(
      "SELECT occurred_at AS at, amount_tl::text AS amount, method FROM ledger_entries WHERE kind = 'gelir' AND customer_phone = $1 ORDER BY occurred_at DESC LIMIT 1",
      [phone],
    );
    const receivedTl = Number(sum.rows[0].t);
    const items = allocate(r.rows.map((x) => ({ id: String(x.id), title: String(x.title), dueDate: String(x.due), amountTl: Number(x.amount) })), receivedTl);
    const totalTl = round(items.reduce((a, i) => a + i.amountTl, 0));
    const coveredTl = round(items.reduce((a, i) => a + i.paidTl, 0));
    const l = last.rows[0];
    return {
      items, totalTl, coveredTl, receivedTl, remainingTl: round(totalTl - coveredTl),
      nextDue: items.find((i) => i.status !== "odendi") ?? null,
      lastPayment: l ? { at: new Date(l.at).toISOString(), amountTl: Number(l.amount), method: String(l.method) } : null,
    };
  });
}

// Planı baştan yazar (boş liste planı siler).
export async function saveInstallmentPlan(db: Db, tenantId: string, phone: string, raw: unknown, actor?: string, scope: Scope = ALL_SCOPE): Promise<void> {
  if (!/^\d{10,15}$/.test(phone)) throw new AppError(422, "validation", ["phone"]);
  const list = (raw as { items?: unknown })?.items;
  if (!Array.isArray(list) || list.length > MAX_ITEMS) throw new AppError(422, "validation", ["items"]);
  const bad = new Set<string>();
  const rows = list.map((v) => {
    const b = (v ?? {}) as Record<string, unknown>;
    const title = typeof b.title === "string" ? b.title.trim() : "";
    const dueDate = typeof b.dueDate === "string" ? b.dueDate : "";
    const amountTl = round(Number(typeof b.amountTl === "string" ? b.amountTl.replace(",", ".") : b.amountTl));
    if (title.length < 1 || title.length > 80) bad.add("title");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || Number.isNaN(new Date(`${dueDate}T12:00:00Z`).getTime())) bad.add("dueDate");
    if (!Number.isFinite(amountTl) || amountTl <= 0 || amountTl > 100_000_000) bad.add("amountTl");
    return { title, dueDate, amountTl };
  });
  if (bad.size) throw new AppError(422, "validation", [...bad]);
  await withTenant(db, tenantId, async (tx) => {
    if (!(await visibleTo(tx, phone, scope))) throw new AppError(404, "not_found");
    await tx.query("DELETE FROM customer_installments WHERE customer_phone = $1", [phone]);
    for (const r of rows) {
      await tx.query("INSERT INTO customer_installments (id, tenant_id, customer_phone, title, due_date, amount_tl) VALUES ($1, $2, $3, $4, $5, $6)",
        [randomUUID(), tenantId, phone, r.title, r.dueDate, r.amountTl]);
    }
    await audit(tx, tenantId, actor, "customer.installments", phone, { count: rows.length, totalTl: round(rows.reduce((a, r) => a + r.amountTl, 0)) });
  });
}
