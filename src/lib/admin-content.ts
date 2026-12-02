import { randomUUID } from "node:crypto";
import { Db } from "./db";
import { AppError } from "./errors";
import { adminAudit, diff, type Actor } from "./admin-audit";
import { SECTOR_KEYS } from "./sectors";

// Sistem duyuruları (işletme panellerinde bant) ve içerik sayfaları (/sayfa/<adres>).

// ---------- Duyurular ----------
export type AnnounceLevel = "info" | "warning" | "success";
export interface Announcement { id: string; title: string; body: string; level: AnnounceLevel; audience: string; startsAt: string; endsAt: string | null; active: boolean; createdAt: string }
// Hedef kitle: tüm işletmeler ya da tek bir sektör.
export const AUDIENCES = ["all", ...SECTOR_KEYS] as const;

const toAnn = (x: Record<string, unknown>): Announcement => ({
  id: String(x.id), title: String(x.title), body: String(x.body), level: x.level as AnnounceLevel, audience: String(x.audience),
  startsAt: new Date(x.starts_at as string).toISOString(), endsAt: x.ends_at ? new Date(x.ends_at as string).toISOString() : null, active: Boolean(x.active), createdAt: new Date(x.created_at as string).toISOString(),
});

export async function listAnnouncements(db: Db): Promise<Announcement[]> {
  const r = await db.transaction((tx) => tx.query<Record<string, unknown>>("SELECT * FROM announcements ORDER BY created_at DESC"));
  return r.rows.map(toAnn);
}

// İşletme paneli: yayında, zamanı gelmiş ve bitmemiş duyurular (tümü + işletmenin sektörü).
export async function activeAnnouncements(db: Db, sector: string | null): Promise<Announcement[]> {
  const r = await db.transaction((tx) => tx.query<Record<string, unknown>>(
    "SELECT * FROM announcements WHERE active AND starts_at <= now() AND (ends_at IS NULL OR ends_at > now()) AND (audience = 'all' OR audience = $1) ORDER BY starts_at DESC LIMIT 3",
    [sector ?? "all"],
  ));
  return r.rows.map(toAnn);
}

function parseAnn(raw: unknown) {
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad: string[] = [];
  const title = typeof b.title === "string" ? b.title.trim() : "";
  const body = typeof b.body === "string" ? b.body.trim() : "";
  if (title.length < 2 || title.length > 120) bad.push("title");
  if (body.length > 1000) bad.push("body");
  const level = (["info", "warning", "success"].includes(String(b.level)) ? b.level : "info") as AnnounceLevel;
  const audience = (AUDIENCES as readonly string[]).includes(String(b.audience)) ? String(b.audience) : (bad.push("audience"), "all");
  const ts = (v: unknown, f: string) => { if (v === undefined || v === null || v === "") return null; const d = new Date(String(v)); if (Number.isNaN(d.getTime())) { bad.push(f); return null; } return d.toISOString(); };
  const startsAt = ts(b.startsAt, "startsAt") ?? new Date().toISOString();
  const endsAt = ts(b.endsAt, "endsAt");
  if (endsAt && endsAt <= startsAt) bad.push("endsAt");
  const active = b.active === undefined ? true : b.active === true;
  if (bad.length) throw new AppError(422, "validation", bad);
  return { title, body, level, audience, startsAt, endsAt, active };
}

export async function saveAnnouncement(db: Db, actor: Actor | undefined, id: string | null, raw: unknown): Promise<string> {
  const a = parseAnn(raw);
  return db.transaction(async (tx) => {
    const vals = [a.title, a.body, a.level, a.audience, a.startsAt, a.endsAt, a.active];
    if (!id) {
      const nid = randomUUID();
      await tx.query("INSERT INTO announcements (id, title, body, level, audience, starts_at, ends_at, active) VALUES ($8, $1, $2, $3, $4, $5, $6, $7)", [...vals, nid]);
      await adminAudit(tx, actor, "announcement.create", "announcement", nid, a.title, null, a);
      return nid;
    }
    const cur = await tx.query<Record<string, unknown>>("SELECT * FROM announcements WHERE id = $1 FOR UPDATE", [id]);
    if (!cur.rows.length) throw new AppError(404, "not_found");
    await tx.query("UPDATE announcements SET title = $1, body = $2, level = $3, audience = $4, starts_at = $5, ends_at = $6, active = $7 WHERE id = $8", [...vals, id]);
    const o = toAnn(cur.rows[0]);
    const d = diff({ title: o.title, body: o.body, level: o.level, audience: o.audience, startsAt: o.startsAt, endsAt: o.endsAt, active: o.active }, a);
    if (d) await adminAudit(tx, actor, "announcement.update", "announcement", id, a.title, d.before, d.after);
    return id;
  });
}

export async function deleteAnnouncement(db: Db, actor: Actor | undefined, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.query<Record<string, unknown>>("DELETE FROM announcements WHERE id = $1 RETURNING title, body, audience", [id]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    await adminAudit(tx, actor, "announcement.delete", "announcement", id, String(r.rows[0].title), r.rows[0], null);
  });
}

// ---------- Sayfalar ----------
export interface CmsPage { id: string; slug: string; title: string; description: string; body: string; published: boolean; updatedAt: string; createdAt: string }
const toPage = (x: Record<string, unknown>): CmsPage => ({
  id: String(x.id), slug: String(x.slug), title: String(x.title), description: String(x.description), body: String(x.body), published: Boolean(x.published),
  updatedAt: new Date(x.updated_at as string).toISOString(), createdAt: new Date(x.created_at as string).toISOString(),
});
// Uygulamanın kendi yollarıyla çakışmasın diye sayfalar /sayfa/<adres> altında yayınlanır.
export const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export async function listPages(db: Db): Promise<CmsPage[]> {
  const r = await db.transaction((tx) => tx.query<Record<string, unknown>>("SELECT * FROM cms_pages ORDER BY updated_at DESC"));
  return r.rows.map(toPage);
}

export async function getPublishedPage(db: Db, slug: string): Promise<CmsPage | null> {
  if (!SLUG.test(slug)) return null;
  const r = await db.transaction((tx) => tx.query<Record<string, unknown>>("SELECT * FROM cms_pages WHERE slug = $1 AND published", [slug]));
  return r.rows[0] ? toPage(r.rows[0]) : null;
}

function parsePage(raw: unknown) {
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad: string[] = [];
  const slug = typeof b.slug === "string" ? b.slug.trim().toLowerCase() : "";
  if (!SLUG.test(slug) || slug.length > 80) bad.push("slug");
  const title = typeof b.title === "string" ? b.title.trim() : "";
  if (title.length < 2 || title.length > 120) bad.push("title");
  const description = typeof b.description === "string" ? b.description.trim() : "";
  if (description.length > 300) bad.push("description");
  const body = typeof b.body === "string" ? b.body.replace(/\r\n/g, "\n") : "";
  if (body.length > 50000) bad.push("body");
  const published = b.published === true;
  if (bad.length) throw new AppError(422, "validation", bad);
  return { slug, title, description, body, published };
}

export async function savePage(db: Db, actor: Actor | undefined, id: string | null, raw: unknown): Promise<string> {
  const p = parsePage(raw);
  return db.transaction(async (tx) => {
    const dup = await tx.query("SELECT 1 FROM cms_pages WHERE slug = $1 AND id <> $2", [p.slug, id ?? ""]);
    if (dup.rows.length) throw new AppError(409, "duplicate_slug");
    if (!id) {
      const nid = randomUUID();
      await tx.query("INSERT INTO cms_pages (id, slug, title, description, body, published) VALUES ($1, $2, $3, $4, $5, $6)", [nid, p.slug, p.title, p.description, p.body, p.published]);
      await adminAudit(tx, actor, "page.create", "page", nid, p.title, null, { slug: p.slug, title: p.title, published: p.published });
      return nid;
    }
    const cur = await tx.query<Record<string, unknown>>("SELECT * FROM cms_pages WHERE id = $1 FOR UPDATE", [id]);
    if (!cur.rows.length) throw new AppError(404, "not_found");
    await tx.query("UPDATE cms_pages SET slug = $2, title = $3, description = $4, body = $5, published = $6, updated_at = now() WHERE id = $1", [id, p.slug, p.title, p.description, p.body, p.published]);
    const o = toPage(cur.rows[0]);
    const d = diff({ slug: o.slug, title: o.title, description: o.description, published: o.published, body: o.body.length }, { ...p, body: p.body.length });
    if (o.body !== p.body && d) d.after.body = `${p.body.length} karakter (içerik değişti)`;
    if (d) await adminAudit(tx, actor, "page.update", "page", id, p.title, d.before, d.after);
    return id;
  });
}

export async function deletePage(db: Db, actor: Actor | undefined, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.query<Record<string, unknown>>("DELETE FROM cms_pages WHERE id = $1 RETURNING slug, title, published", [id]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    await adminAudit(tx, actor, "page.delete", "page", id, String(r.rows[0].title), r.rows[0], null);
  });
}
