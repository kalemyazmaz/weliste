import ExcelJS from "exceljs";
import { Db, withTenant } from "./db";
import { AppError } from "./errors";
import { normalizePhone } from "./service";
import { addLedgerEntry } from "./ledger";
import { addStaff } from "./workspace";
import { createAppointment } from "./appointments";
import type { Period, Report } from "./reports";

// Excel: rapor dışa aktarma, içe aktarma şablonları ve yüklenen dosyanın işlenmesi.
// İçe aktarmada her satır ayrı işlenir; hatalı satır atlanır ve satır numarasıyla raporlanır.

export type ImportType = "musteriler" | "personel" | "gelir-gider" | "randevular";
export const IMPORT_TYPES: ImportType[] = ["musteriler", "personel", "gelir-gider", "randevular"];
interface Col { key: string; header: string; required?: boolean; width?: number; example: string | number }
export const TEMPLATES: Record<ImportType, { title: string; note: string; cols: Col[] }> = {
  musteriler: {
    title: "Müşteriler",
    note: "Telefonu aynı olan müşteri güncellenir, yoksa eklenir.",
    cols: [
      { key: "name", header: "Ad Soyad", required: true, width: 26, example: "Ayşe Yılmaz" },
      { key: "phone", header: "Telefon", required: true, width: 18, example: "05321234567" },
      { key: "email", header: "E-posta", width: 26, example: "ayse@ornek.com" },
      { key: "birth", header: "Doğum Tarihi", width: 16, example: "1995-06-21" },
    ],
  },
  personel: {
    title: "Personel",
    note: "Aynı adda personel varsa satır atlanır.",
    cols: [
      { key: "name", header: "Ad Soyad", required: true, width: 26, example: "Elif Yıldız" },
      { key: "role", header: "Görev", width: 20, example: "Makyaj" },
    ],
  },
  "gelir-gider": {
    title: "Gelir-Gider",
    note: "Tür: Gelir veya Gider. Yöntem: Nakit, Kart veya Havale. Aynı tarih, tür, kategori, tutar ve açıklamadaki kayıt tekrar eklenmez.",
    cols: [
      { key: "date", header: "Tarih", required: true, width: 14, example: "2026-12-01" },
      { key: "kind", header: "Tür", required: true, width: 10, example: "Gelir" },
      { key: "category", header: "Kategori", required: true, width: 22, example: "Saç kesimi" },
      { key: "description", header: "Açıklama", width: 30, example: "" },
      { key: "amount", header: "Tutar", required: true, width: 12, example: 750 },
      { key: "method", header: "Yöntem", width: 12, example: "Nakit" },
      { key: "phone", header: "Müşteri Telefonu", width: 18, example: "" },
    ],
  },
  randevular: {
    title: "Randevular",
    note: "Yalnızca ileri tarihli randevular eklenir; hizmet ve personel adları paneldeki adlarla aynı olmalıdır. Dolu saatler atlanır.",
    cols: [
      { key: "date", header: "Tarih", required: true, width: 14, example: "2026-12-20" },
      { key: "time", header: "Saat", required: true, width: 10, example: "14:30" },
      { key: "name", header: "Müşteri Adı", required: true, width: 24, example: "Ayşe Yılmaz" },
      { key: "phone", header: "Telefon", required: true, width: 18, example: "05321234567" },
      { key: "service", header: "Hizmet", required: true, width: 22, example: "Saç kesimi" },
      { key: "staff", header: "Personel", width: 20, example: "" },
      { key: "note", header: "Not", width: 28, example: "" },
    ],
  },
};

const HEAD_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF134455" } };
const MONEY = '#,##0.00" ₺"';
const DT = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const D = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Istanbul" });
const STATUS: Record<string, string> = { onaylandi: "Onaylı", tamamlandi: "Tamamlandı", gelmedi: "Gelmedi", iptal: "İptal" };
const METHOD: Record<string, string> = { nakit: "Nakit", kart: "Kart", havale: "Havale" };

function sheet(wb: ExcelJS.Workbook, name: string, cols: Array<{ header: string; key: string; width: number; money?: boolean }>, rows: Array<Record<string, unknown>>) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width, style: c.money ? { numFmt: MONEY } : {} }));
  ws.getRow(1).eachCell((cell) => { cell.font = { bold: true, color: { argb: "FFFFFFFF" } }; cell.fill = HEAD_FILL; });
  for (const r of rows) ws.addRow(r);
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return ws;
}

export async function buildReportWorkbook(tenantName: string, report: Report, rows: { appts: Array<Record<string, unknown>>; ledger: Array<Record<string, unknown>>; customers: Array<Record<string, unknown>>; staff: Array<Record<string, unknown>> }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Weliste";
  wb.created = new Date();
  const p: Period = report.period;
  const m = report.money, a = report.appts;
  const ozet = wb.addWorksheet("Özet");
  ozet.columns = [{ width: 32 }, { width: 22 }];
  ozet.addRow([`${tenantName} — Rapor`]).font = { bold: true, size: 14 };
  ozet.addRow([`Dönem: ${D.format(new Date(`${p.from}T12:00:00+03:00`))} – ${D.format(new Date(`${p.lastDay}T12:00:00+03:00`))}`]);
  ozet.addRow([]);
  const line = (label: string, v: number, money = true) => { const r = ozet.addRow([label, v]); if (money) r.getCell(2).numFmt = MONEY; };
  line("Toplam gelir", m.income); line("Toplam gider", m.expense); line("Net", m.net);
  line("Önceki dönem geliri", m.prevIncome); line("Hizmet geliri", m.serviceIncome); line("Satış geliri", m.saleIncome); line("Diğer gelir", m.otherIncome);
  line("Günlük ortalama gelir", m.dailyAvg); line("Gelir olan gün", m.activeDays, false);
  line("Randevu (toplam)", a.total, false); line("Tamamlanan", a.completed, false); line("Gelmedi", a.noShow, false); line("İptal", a.cancelled, false);
  line("Tamamlanan randevu değeri", a.completedValue); line("Ortalama randevu değeri", a.avgValue); line("Kaçan gelir (gelmedi + iptal)", a.missedValue);
  line("Aktif müşteri", report.customers.active, false); line("Yeni müşteri", report.customers.newCount, false); line("Açık bakiye (bugün)", report.customers.openBalance);

  sheet(wb, "Randevular", [
    { header: "Tarih", key: "date", width: 18 }, { header: "Müşteri", key: "name", width: 24 }, { header: "Telefon", key: "phone", width: 16 },
    { header: "Hizmet", key: "service", width: 22 }, { header: "Personel", key: "staff", width: 18 }, { header: "Durum", key: "status", width: 12 },
    { header: "Tutar", key: "total", width: 12, money: true }, { header: "Ödenen", key: "paid", width: 12, money: true }, { header: "Kalan", key: "balance", width: 12, money: true }, { header: "Not", key: "note", width: 24 },
  ], rows.appts.map((r) => ({
    date: DT.format(new Date(r.starts_at as string)), name: r.customer_name, phone: `+${r.customer_phone}`, service: r.service_name, staff: r.staff ?? "",
    status: STATUS[String(r.status)] ?? r.status, total: Number(r.total), paid: Number(r.paid), balance: r.status === "onaylandi" ? Math.max(0, Number(r.total) - Number(r.paid)) : 0, note: r.note ?? "",
  })));

  sheet(wb, "Personel", [
    { header: "Personel", key: "name", width: 24 }, { header: "Randevu", key: "total", width: 10 }, { header: "Tamamlanan", key: "completed", width: 12 },
    { header: "Gelmedi", key: "noShow", width: 10 }, { header: "Randevu değeri", key: "value", width: 16, money: true }, { header: "Kasaya giren gelir", key: "income", width: 18, money: true },
  ], report.staff.map((s) => ({ ...s })));

  sheet(wb, "Müşteriler", [
    { header: "Ad Soyad", key: "name", width: 26 }, { header: "Telefon", key: "phone", width: 16 }, { header: "E-posta", key: "email", width: 26 },
    { header: "Doğum Tarihi", key: "birth", width: 14 }, { header: "Randevu sayısı", key: "visits", width: 14 }, { header: "Son randevu", key: "last", width: 18 },
    { header: "Dönemde ödeme", key: "paid", width: 16, money: true },
  ], rows.customers.map((r) => ({
    name: r.name, phone: `+${r.phone}`, email: r.email, birth: r.birth_date ?? "", visits: Number(r.visits),
    last: r.last_at ? DT.format(new Date(r.last_at as string)) : "", paid: Number(r.paid),
  })));

  sheet(wb, "Gelir-Gider", [
    { header: "Tarih", key: "date", width: 18 }, { header: "Fiş No", key: "receipt", width: 10 }, { header: "Tür", key: "kind", width: 8 },
    { header: "Kategori", key: "category", width: 22 }, { header: "Açıklama", key: "description", width: 30 }, { header: "Tutar", key: "amount", width: 12, money: true },
    { header: "Yöntem", key: "method", width: 10 }, { header: "Personel", key: "staff", width: 18 }, { header: "Müşteri Telefonu", key: "phone", width: 16 },
  ], rows.ledger.map((r) => ({
    date: DT.format(new Date(r.occurred_at as string)), receipt: r.receipt_no, kind: r.kind === "gelir" ? "Gelir" : "Gider", category: r.category,
    description: r.description, amount: Number(r.amount), method: METHOD[String(r.method)] ?? r.method, staff: r.staff ?? "", phone: r.customer_phone ? `+${r.customer_phone}` : "",
  })));

  sheet(wb, "Kategoriler", [
    { header: "Tür", key: "kind", width: 8 }, { header: "Kategori", key: "category", width: 26 }, { header: "Adet", key: "count", width: 8 }, { header: "Toplam", key: "total", width: 14, money: true },
  ], report.categories.map((c) => ({ ...c, kind: c.kind === "gelir" ? "Gelir" : "Gider" })));

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function buildTemplate(type: ImportType): Promise<Buffer> {
  const t = TEMPLATES[type];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(t.title, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = t.cols.map((c) => ({ header: c.required ? `${c.header} *` : c.header, key: c.key, width: c.width ?? 18 }));
  ws.getRow(1).eachCell((cell) => { cell.font = { bold: true, color: { argb: "FFFFFFFF" } }; cell.fill = HEAD_FILL; });
  ws.addRow(Object.fromEntries(t.cols.map((c) => [c.key, c.example])));
  // Telefon ve tarih sütunları metin olarak kalsın (baştaki 0 silinmesin).
  t.cols.forEach((c, i) => { if (["phone", "date", "time", "birth"].includes(c.key)) ws.getColumn(i + 1).numFmt = "@"; });
  const help = wb.addWorksheet("Açıklama");
  help.columns = [{ width: 110 }];
  help.addRow(["* ile işaretli sütunlar zorunludur. İlk sayfadaki örnek satırı silip kendi verilerinizi yazın."]);
  help.addRow([t.note]);
  help.addRow(["Tarih biçimi: YYYY-AA-GG (örn. 2026-12-01) veya GG.AA.YYYY. Saat biçimi: SS:DD (örn. 14:30)."]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ---------- Okuma ----------
const norm = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/\*/g, "").replace(/\s+/g, " ").trim();

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("text" in v && typeof v.text === "string") return v.text;
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    return "";
  }
  return String(v).trim();
}

// Excel tarih/saat hücreleri UTC olarak gelir; yerel değer UTC bileşenlerinden okunur.
function toDate(v: ExcelJS.CellValue): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = cellText(v);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}
function toTime(v: ExcelJS.CellValue): string | null {
  if (v instanceof Date) return `${String(v.getUTCHours()).padStart(2, "0")}:${String(v.getUTCMinutes()).padStart(2, "0")}`;
  if (typeof v === "number" && v >= 0 && v < 1) { const mins = Math.round(v * 1440); return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`; }
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(cellText(v));
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
}
const validDate = (d: string | null): d is string => {
  if (!d) return false;
  const t = new Date(`${d}T12:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
};

export interface ParsedRow { row: number; raw: Record<string, ExcelJS.CellValue> }

export async function parseUpload(buf: ArrayBuffer, type: ImportType): Promise<ParsedRow[]> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch { throw new AppError(422, "validation", ["file"]); }
  const t = TEMPLATES[type];
  const ws = wb.worksheets.find((w) => norm(w.name) === norm(t.title)) ?? wb.worksheets[0];
  if (!ws) throw new AppError(422, "validation", ["file"]);
  const headerMap = new Map<number, string>();
  ws.getRow(1).eachCell((cell, col) => {
    const h = norm(cellText(cell.value));
    const c = t.cols.find((x) => norm(x.header) === h);
    if (c) headerMap.set(col, c.key);
  });
  const missing = t.cols.filter((c) => c.required && ![...headerMap.values()].includes(c.key));
  if (missing.length) throw new AppError(422, "validation", missing.map((c) => `column:${c.header}`));
  const rows: ParsedRow[] = [];
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (n === 1) return;
    const raw: Record<string, ExcelJS.CellValue> = {};
    headerMap.forEach((key, col) => { raw[key] = row.getCell(col).value; });
    if (Object.values(raw).every((v) => cellText(v) === "")) return;
    rows.push({ row: n, raw });
  });
  if (rows.length > 2000) throw new AppError(422, "validation", ["rows"]);
  return rows;
}

export interface ImportResult { total: number; imported: number; skipped: number; errors: Array<{ row: number; message: string }>; dryRun: boolean }

// İçe aktarma. dryRun: yalnızca biçim ve eşleşme denetimi, yazma yok (randevuda saat doluluğu denetlenmez).
export async function importRows(db: Db, tenantId: string, type: ImportType, rows: ParsedRow[], opts: { dryRun: boolean; actor?: string }): Promise<ImportResult> {
  const res: ImportResult = { total: rows.length, imported: 0, skipped: 0, errors: [], dryRun: opts.dryRun };
  const fail = (row: number, message: string) => res.errors.push({ row, message });

  if (type === "musteriler") {
    for (const { row, raw } of rows) {
      const name = cellText(raw.name).slice(0, 120);
      const phone = normalizePhone(cellText(raw.phone).replace(/^\+/, ""));
      const email = cellText(raw.email).toLowerCase();
      const birth = raw.birth !== undefined && cellText(raw.birth) ? toDate(raw.birth) : null;
      if (name.length < 2) { fail(row, "Ad soyad en az 2 karakter olmalı."); continue; }
      if (!phone) { fail(row, "Telefon geçersiz (05XX XXX XX XX)."); continue; }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { fail(row, "E-posta geçersiz."); continue; }
      if (cellText(raw.birth) && !validDate(birth)) { fail(row, "Doğum tarihi geçersiz."); continue; }
      if (!opts.dryRun) {
        await withTenant(db, tenantId, (tx) => tx.query(
          `INSERT INTO customer_profiles (tenant_id, customer_phone, name, email, birth_date) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (tenant_id, customer_phone) DO UPDATE SET name = EXCLUDED.name,
             email = CASE WHEN EXCLUDED.email <> '' THEN EXCLUDED.email ELSE customer_profiles.email END,
             birth_date = COALESCE(EXCLUDED.birth_date, customer_profiles.birth_date)`,
          [tenantId, phone, name, email, birth],
        ));
      }
      res.imported++;
    }
    return res;
  }

  if (type === "personel") {
    const existing = await withTenant(db, tenantId, (tx) => tx.query<{ name: string }>("SELECT name FROM staff"));
    const names = new Set(existing.rows.map((r) => norm(r.name)));
    for (const { row, raw } of rows) {
      const name = cellText(raw.name).slice(0, 120);
      const role = cellText(raw.role).slice(0, 80);
      if (name.length < 2) { fail(row, "Ad soyad en az 2 karakter olmalı."); continue; }
      if (names.has(norm(name))) { res.skipped++; continue; }
      if (!opts.dryRun) {
        try { await addStaff(db, tenantId, { name, role }, opts.actor); } catch { fail(row, "Personel eklenemedi."); continue; }
      }
      names.add(norm(name));
      res.imported++;
    }
    return res;
  }

  if (type === "gelir-gider") {
    for (const { row, raw } of rows) {
      const date = toDate(raw.date);
      const kindText = norm(cellText(raw.kind));
      const kind = kindText === "gelir" ? "gelir" : kindText === "gider" ? "gider" : null;
      const category = cellText(raw.category).slice(0, 80);
      const description = cellText(raw.description).slice(0, 300);
      const amount = typeof raw.amount === "number" ? raw.amount : Number(cellText(raw.amount).replace(/[₺\s]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
      const methodText = norm(cellText(raw.method) || "nakit");
      const method = ({ nakit: "nakit", kart: "kart", "kredi kartı": "kart", havale: "havale", eft: "havale" } as Record<string, string>)[methodText];
      const phoneText = cellText(raw.phone).replace(/^\+/, "");
      const phone = phoneText ? normalizePhone(phoneText) : null;
      if (!validDate(date)) { fail(row, "Tarih geçersiz."); continue; }
      if (!kind) { fail(row, "Tür Gelir veya Gider olmalı."); continue; }
      if (!category) { fail(row, "Kategori boş olamaz."); continue; }
      if (!Number.isFinite(amount) || amount <= 0) { fail(row, "Tutar sıfırdan büyük bir sayı olmalı."); continue; }
      if (!method) { fail(row, "Yöntem Nakit, Kart veya Havale olmalı."); continue; }
      if (phoneText && !phone) { fail(row, "Müşteri telefonu geçersiz."); continue; }
      const dup = await withTenant(db, tenantId, (tx) => tx.query(
        `SELECT 1 FROM ledger_entries WHERE kind = $1 AND category = $2 AND amount_tl = $3 AND description = $4
         AND (occurred_at AT TIME ZONE 'Europe/Istanbul')::date = $5::date LIMIT 1`,
        [kind, category, Math.round(amount * 100) / 100, description, date],
      ));
      if (dup.rows.length) { res.skipped++; continue; }
      if (!opts.dryRun) {
        try {
          await addLedgerEntry(db, tenantId, { kind, method, occurredAt: date, description, customerPhone: phone ?? undefined, items: [{ name: category, amountTl: amount }] }, opts.actor);
        } catch { fail(row, "Kayıt eklenemedi."); continue; }
      }
      res.imported++;
    }
    return res;
  }

  // randevular
  const lookups = await withTenant(db, tenantId, async (tx) => ({
    services: (await tx.query<{ id: string; name: string }>("SELECT id, name FROM services WHERE active")).rows,
    staff: (await tx.query<{ id: string; name: string }>("SELECT id, name FROM staff WHERE active")).rows,
  }));
  for (const { row, raw } of rows) {
    const date = toDate(raw.date);
    const time = toTime(raw.time);
    const name = cellText(raw.name).slice(0, 120);
    const phone = normalizePhone(cellText(raw.phone).replace(/^\+/, ""));
    const svc = lookups.services.find((s) => norm(s.name) === norm(cellText(raw.service)));
    const staffName = cellText(raw.staff);
    const staff = staffName ? lookups.staff.find((s) => norm(s.name) === norm(staffName)) : null;
    if (!validDate(date)) { fail(row, "Tarih geçersiz."); continue; }
    if (!time) { fail(row, "Saat geçersiz (SS:DD)."); continue; }
    if (name.length < 2) { fail(row, "Müşteri adı en az 2 karakter olmalı."); continue; }
    if (!phone) { fail(row, "Telefon geçersiz."); continue; }
    if (!svc) { fail(row, `Hizmet bulunamadı: "${cellText(raw.service)}".`); continue; }
    if (staffName && !staff) { fail(row, `Personel bulunamadı: "${staffName}".`); continue; }
    if (new Date(`${date}T${time}:00+03:00`).getTime() <= Date.now()) { fail(row, "Geçmiş tarihli randevu eklenemez."); continue; }
    if (!opts.dryRun) {
      try {
        await createAppointment(db, tenantId, { serviceId: svc.id, staffId: staff?.id ?? null, date, time, customerName: name, customerPhone: phone, note: cellText(raw.note).slice(0, 500) }, { actor: opts.actor, publicBooking: false });
      } catch (e) {
        const err = e as AppError;
        fail(row, err.status === 409 ? "Bu saat dolu." : err.fields?.includes("time") ? "Saat çalışma saatleri dışında ya da 30 dakikalık adımda değil." : err.fields?.includes("date") ? "İşletme o gün kapalı." : "Randevu eklenemedi.");
        continue;
      }
    }
    res.imported++;
  }
  return res;
}
