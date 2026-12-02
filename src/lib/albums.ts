import { randomBytes, randomUUID } from "node:crypto";
import { Db, withTenant } from "./db";
import { AppError } from "./errors";
import { audit, getTenant, normalizePhone } from "./service";
import { getModules } from "./modules";
import { moduleAppliesTo } from "./module-catalog";
import { borderOf, cleanSpreads, DEFAULT_BINDING, innerSize, LAYOUTS, MATERIALS, COLORS, photoDpi, SIZE_KEYS, SIZES, spreadRects, type AlbumSize, type Binding, type Spread } from "./album-catalog";
import { imageSize } from "./image-size";
import { listDeliverySessions } from "./delivery";
import { deleteObject, headObject, putObject, readUrl, safeKey, storageDriver, uploadUrl } from "./storage";

// Albüm tasarımı: albüm kaydı, yüksek çözünürlüklü dosyalar (R2), açılımlar, cilt, durum ve müşteri onayı.

export const MAX_ASSET_BYTES = 60 * 1024 * 1024; // tek dosya en fazla 60 MB
export const MAX_THUMB_BYTES = 2 * 1024 * 1024;
const MAX_ASSETS = 400;
const MIMES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/tiff": "tif" };

export interface AlbumSummary { id: string; title: string; clientName: string; clientPhone: string; size: AlbumSize; status: string; spreadCount: number; assetCount: number; shareToken: string; updatedAt: string; coverUrl?: string | null }
export interface AlbumAsset { id: string; filename: string; width: number; height: number; bytes: number; thumbUrl: string; fullUrl: string; source: string | null }
export interface AlbumDetail extends AlbumSummary { binding: Binding; spreads: Spread[]; clientNote: string; assets: AlbumAsset[] }

export async function requireAlbumsModule(db: Db, tenantId: string): Promise<void> {
  const tenant = await getTenant(db, tenantId);
  if (!tenant || !moduleAppliesTo("albums", tenant.sector)) throw new AppError(404, "not_found");
  if (!(await getModules(db, tenantId)).albums) throw new AppError(404, "not_found");
}

const toSummary = (x: Record<string, unknown>): AlbumSummary => ({
  id: String(x.id), title: String(x.title), clientName: String(x.client_name), clientPhone: String(x.client_phone ?? ""), size: x.size as AlbumSize, status: String(x.status),
  spreadCount: Array.isArray(x.spreads) ? x.spreads.length : 0, assetCount: Number(x.asset_count ?? 0), shareToken: String(x.share_token),
  updatedAt: new Date(x.updated_at as string).toISOString(),
});

export async function listAlbums(db: Db, tenantId: string): Promise<AlbumSummary[]> {
  await requireAlbumsModule(db, tenantId);
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<Record<string, unknown>>(
      `SELECT a.*, (SELECT count(*)::int FROM album_assets s WHERE s.album_id = a.id) AS asset_count,
              COALESCE(
                (SELECT COALESCE(s.thumb_key, s.storage_key) FROM album_assets s WHERE s.album_id = a.id AND s.id = a.binding->>'coverAssetId'),
                (SELECT COALESCE(s.thumb_key, s.storage_key) FROM album_assets s WHERE s.album_id = a.id ORDER BY s.created_at LIMIT 1)
              ) AS cover_key
       FROM albums a ORDER BY a.updated_at DESC LIMIT 200`,
    );
    return r.rows;
  }).then((rows) => Promise.all(rows.map(async (x) => ({ ...toSummary(x), coverUrl: x.cover_key ? await readUrl(String(x.cover_key)) : null }))));
}

function parseBinding(raw: unknown): Binding {
  const b = (raw ?? {}) as Record<string, unknown>;
  return {
    material: typeof b.material === "string" && (MATERIALS as readonly string[]).includes(b.material) ? b.material : DEFAULT_BINDING.material,
    color: typeof b.color === "string" && (COLORS as readonly string[]).includes(b.color) ? b.color : DEFAULT_BINDING.color,
    coverText: typeof b.coverText === "string" ? b.coverText.trim().slice(0, 60) : "",
    box: b.box === true,
    coverAssetId: typeof b.coverAssetId === "string" && /^[A-Za-z0-9-]{1,64}$/.test(b.coverAssetId) ? b.coverAssetId : null,
  };
}

export async function createAlbum(db: Db, tenantId: string, raw: unknown, actor?: string): Promise<string> {
  await requireAlbumsModule(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  const title = typeof b.title === "string" ? b.title.trim() : "";
  const clientName = typeof b.clientName === "string" ? b.clientName.trim().slice(0, 120) : "";
  const clientPhone = b.clientPhone ? normalizePhone(b.clientPhone) : "";
  const size = (SIZE_KEYS as string[]).includes(String(b.size)) ? (b.size as AlbumSize) : null;
  const pages = b.spreads === undefined ? 10 : Number(b.spreads);
  const bad: string[] = [];
  if (title.length < 2 || title.length > 120) bad.push("title");
  if (!size) bad.push("size");
  if (!Number.isInteger(pages) || pages < 1 || pages > 60) bad.push("spreads");
  if (clientPhone === null) bad.push("clientPhone");
  if (bad.length) throw new AppError(422, "validation", bad);
  const id = randomUUID();
  const spreads: Spread[] = Array.from({ length: pages }, (_, i) => ({ layout: i === 0 ? "tam" : "ikili", photos: Array(LAYOUTS[i === 0 ? "tam" : "ikili"].slots.length).fill(null) }));
  await withTenant(db, tenantId, async (tx) => {
    await tx.query(
      "INSERT INTO albums (id, tenant_id, title, client_name, client_phone, size, binding, spreads, share_token) VALUES ($1, $2, $3, $4, $9, $5, $6::jsonb, $7::jsonb, $8)",
      [id, tenantId, title, clientName, size, JSON.stringify(DEFAULT_BINDING), JSON.stringify(spreads), randomBytes(24).toString("base64url"), clientPhone ?? ""],
    );
    await audit(tx, tenantId, actor, "album.create", id, { size });
  });
  return id;
}

async function assetsFor(rows: Array<Record<string, unknown>>): Promise<AlbumAsset[]> {
  return Promise.all(rows.map(async (x) => ({
    id: String(x.id), filename: String(x.filename), width: Number(x.width), height: Number(x.height), bytes: Number(x.bytes),
    thumbUrl: await readUrl(String(x.thumb_key ?? x.storage_key)),
    fullUrl: await readUrl(String(x.storage_key), String(x.filename)),
    source: x.source_ref ? String(x.source_ref) : null,
  })));
}

export async function getAlbum(db: Db, tenantId: string, id: string): Promise<AlbumDetail> {
  await requireAlbumsModule(db, tenantId);
  const { row, assets } = await withTenant(db, tenantId, async (tx) => {
    const a = await tx.query<Record<string, unknown>>("SELECT * FROM albums WHERE id = $1", [id]);
    if (!a.rows.length) throw new AppError(404, "not_found");
    const s = await tx.query<Record<string, unknown>>("SELECT * FROM album_assets WHERE album_id = $1 ORDER BY created_at", [id]);
    return { row: a.rows[0], assets: s.rows };
  });
  return {
    ...toSummary({ ...row, asset_count: assets.length }),
    binding: { ...DEFAULT_BINDING, ...(row.binding as Binding) },
    spreads: row.spreads as Spread[],
    clientNote: String(row.client_note),
    assets: await assetsFor(assets),
  };
}

export async function updateAlbum(db: Db, tenantId: string, id: string, raw: unknown, actor?: string): Promise<void> {
  await requireAlbumsModule(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  await withTenant(db, tenantId, async (tx) => {
    const cur = await tx.query<Record<string, unknown>>("SELECT id FROM albums WHERE id = $1", [id]);
    if (!cur.rows.length) throw new AppError(404, "not_found");
    const sets: string[] = [];
    const vals: unknown[] = [id];
    const set = (col: string, v: unknown, cast = "") => { vals.push(v); sets.push(`${col} = $${vals.length}${cast}`); };
    if (b.title !== undefined) { const t = String(b.title).trim(); if (t.length < 2 || t.length > 120) throw new AppError(422, "validation", ["title"]); set("title", t); }
    if (b.clientName !== undefined) set("client_name", String(b.clientName).trim().slice(0, 120));
    if (b.clientPhone !== undefined) {
      const ph = b.clientPhone ? normalizePhone(b.clientPhone) : "";
      if (ph === null) throw new AppError(422, "validation", ["clientPhone"]);
      set("client_phone", ph);
    }
    if (b.size !== undefined) { if (!(SIZE_KEYS as string[]).includes(String(b.size))) throw new AppError(422, "validation", ["size"]); set("size", b.size); }
    if (b.binding !== undefined) {
      const binding = parseBinding(b.binding);
      // Kapak görseli bu albümün dosyalarından biri olmalı.
      if (binding.coverAssetId) {
        const ok = await tx.query("SELECT 1 FROM album_assets WHERE id = $1 AND album_id = $2", [binding.coverAssetId, id]);
        if (!ok.rows.length) throw new AppError(422, "validation", ["coverAssetId"]);
      }
      set("binding", JSON.stringify(binding), "::jsonb");
    }
    if (b.spreads !== undefined) {
      const ids = await tx.query<{ id: string }>("SELECT id FROM album_assets WHERE album_id = $1", [id]);
      const spreads = cleanSpreads(b.spreads, new Set(ids.rows.map((r) => r.id)));
      if (!spreads) throw new AppError(422, "validation", ["spreads"]);
      set("spreads", JSON.stringify(spreads), "::jsonb");
    }
    if (b.status !== undefined) {
      if (!["taslak", "musteride", "onaylandi", "baskida", "teslim"].includes(String(b.status))) throw new AppError(422, "validation", ["status"]);
      set("status", b.status);
    }
    if (!sets.length) return;
    await tx.query(`UPDATE albums SET ${sets.join(", ")}, updated_at = now() WHERE id = $1`, vals);
    await audit(tx, tenantId, actor, "album.update", id, { fields: Object.keys(b).filter((k) => k !== "spreads") });
  });
}

export async function deleteAlbum(db: Db, tenantId: string, id: string, actor?: string): Promise<void> {
  await requireAlbumsModule(db, tenantId);
  const keys = await withTenant(db, tenantId, async (tx) => {
    const k = await tx.query<{ storage_key: string; thumb_key: string | null }>("SELECT storage_key, thumb_key FROM album_assets WHERE album_id = $1", [id]);
    const r = await tx.query("DELETE FROM albums WHERE id = $1 RETURNING id", [id]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    await audit(tx, tenantId, actor, "album.delete", id, { assets: k.rows.length });
    return k.rows.flatMap((x) => [x.storage_key, x.thumb_key].filter(Boolean) as string[]);
  });
  for (const key of keys) await deleteObject(key).catch(() => undefined);
}

// Yükleme izni: dosya türü ve boyutu denetlenir, kiracı ve albüme özel anahtar üretilir (asıl dosya + küçük önizleme).
export async function prepareUpload(db: Db, tenantId: string, albumId: string, raw: unknown): Promise<{ assetId: string; key: string; thumbKey: string; put: { url: string; headers: Record<string, string> }; thumbPut: { url: string; headers: Record<string, string> } }> {
  await requireAlbumsModule(db, tenantId);
  if (storageDriver() === "none") throw new AppError(503, "storage_not_configured");
  const b = (raw ?? {}) as Record<string, unknown>;
  const mime = String(b.mime ?? "");
  const bytes = Number(b.bytes);
  if (!MIMES[mime]) throw new AppError(422, "validation", ["mime"]);
  if (!Number.isInteger(bytes) || bytes < 1 || bytes > MAX_ASSET_BYTES) throw new AppError(422, "validation", ["bytes"]);
  await withTenant(db, tenantId, async (tx) => {
    const a = await tx.query("SELECT 1 FROM albums WHERE id = $1", [albumId]);
    if (!a.rows.length) throw new AppError(404, "not_found");
    const n = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM album_assets WHERE album_id = $1", [albumId]);
    if (n.rows[0].n >= MAX_ASSETS) throw new AppError(422, "validation", ["limit"]);
  });
  const assetId = randomUUID();
  const key = `t/${tenantId}/album/${albumId}/${assetId}.${MIMES[mime]}`;
  const thumbKey = `t/${tenantId}/album/${albumId}/${assetId}-thumb.jpg`;
  return { assetId, key, thumbKey, put: await uploadUrl(key, mime, bytes), thumbPut: await uploadUrl(thumbKey, "image/jpeg", MAX_THUMB_BYTES) };
}

// Yükleme sonrası kayıt: dosyanın depoda olduğu ve boyutunun bildirilenle uyumlu olduğu doğrulanır.
export async function confirmUpload(db: Db, tenantId: string, albumId: string, raw: unknown, actor?: string): Promise<string> {
  await requireAlbumsModule(db, tenantId);
  const b = (raw ?? {}) as Record<string, unknown>;
  const key = String(b.key ?? ""), thumbKey = b.thumbKey ? String(b.thumbKey) : null;
  const prefix = `t/${tenantId}/album/${albumId}/`;
  const filename = String(b.filename ?? "").replace(/[\r\n\\/]/g, "_").slice(0, 200);
  const width = Number(b.width), height = Number(b.height);
  const mime = String(b.mime ?? "");
  const bad: string[] = [];
  if (!safeKey(key) || !key.startsWith(prefix)) bad.push("key");
  if (thumbKey && (!safeKey(thumbKey) || !thumbKey.startsWith(prefix))) bad.push("thumbKey");
  if (!filename) bad.push("filename");
  if (!MIMES[mime]) bad.push("mime");
  if (!Number.isInteger(width) || width < 1 || width > 30000 || !Number.isInteger(height) || height < 1 || height > 30000) bad.push("size");
  if (bad.length) throw new AppError(422, "validation", bad);
  const head = await headObject(key);
  if (!head || head.bytes < 1 || head.bytes > MAX_ASSET_BYTES) {
    if (head) { await deleteObject(key).catch(() => undefined); if (thumbKey) await deleteObject(thumbKey).catch(() => undefined); }
    throw new AppError(422, "validation", ["upload"]);
  }
  const thumbOk = thumbKey ? Boolean(await headObject(thumbKey)) : false;
  const id = key.slice(prefix.length).split(".")[0];
  await withTenant(db, tenantId, async (tx) => {
    const a = await tx.query("SELECT 1 FROM albums WHERE id = $1", [albumId]);
    if (!a.rows.length) throw new AppError(404, "not_found");
    await tx.query(
      `INSERT INTO album_assets (id, tenant_id, album_id, storage_key, thumb_key, filename, mime, bytes, width, height)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (storage_key) DO NOTHING`,
      [id, tenantId, albumId, key, thumbOk ? thumbKey : null, filename, mime, head.bytes, width, height],
    );
    await tx.query("UPDATE albums SET updated_at = now() WHERE id = $1", [albumId]);
    await audit(tx, tenantId, actor, "album.asset", albumId, { bytes: head.bytes });
  });
  return id;
}

export async function deleteAsset(db: Db, tenantId: string, albumId: string, assetId: string, actor?: string): Promise<void> {
  await requireAlbumsModule(db, tenantId);
  const keys = await withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<{ storage_key: string; thumb_key: string | null }>("DELETE FROM album_assets WHERE id = $1 AND album_id = $2 RETURNING storage_key, thumb_key", [assetId, albumId]);
    // Silinen dosya kapak görseliyse kapak temizlenir.
    await tx.query("UPDATE albums SET binding = binding - 'coverAssetId' WHERE id = $1 AND binding->>'coverAssetId' = $2", [albumId, assetId]);
    if (!r.rows.length) throw new AppError(404, "not_found");
    // Açılımlardaki referansları temizle.
    const a = await tx.query<{ spreads: Spread[] }>("SELECT spreads FROM albums WHERE id = $1", [albumId]);
    const spreads = (a.rows[0]?.spreads ?? []).map((s) => ({ ...s, photos: s.photos.map((p) => (p === assetId ? null : p)), ...(s.crops ? { crops: s.crops.map((c, i) => (s.photos[i] === assetId ? null : c)) } : {}) }));
    await tx.query("UPDATE albums SET spreads = $2::jsonb, updated_at = now() WHERE id = $1", [albumId, JSON.stringify(spreads)]);
    await audit(tx, tenantId, actor, "album.asset_delete", albumId, {});
    return [r.rows[0].storage_key, r.rows[0].thumb_key].filter(Boolean) as string[];
  });
  for (const k of keys) await deleteObject(k).catch(() => undefined);
}

// Baskı öncesi kontrol: boş kutular ve düşük çözünürlüklü yerleşimler.
export function prepress(album: Pick<AlbumDetail, "size" | "spreads" | "assets">) {
  const byId = new Map(album.assets.map((a) => [a.id, a]));
  const issues: Array<{ spread: number; slot: number; kind: "bos" | "dusuk" | "orta"; dpi?: number; filename?: string }> = [];
  album.spreads.forEach((s, si) => {
    const border = borderOf(s);
    spreadRects(album.size, s).forEach((rect, i) => {
      const id = s.photos[i];
      if (!id) { issues.push({ spread: si + 1, slot: i + 1, kind: "bos" }); return; }
      const a = byId.get(id);
      if (!a) return;
      const inner = innerSize(rect, border);
      const dpi = photoDpi(inner.w, inner.h, a, s.crops?.[i] ?? undefined);
      if (dpi < 150) issues.push({ spread: si + 1, slot: i + 1, kind: "dusuk", dpi, filename: a.filename });
      else if (dpi < 250) issues.push({ spread: si + 1, slot: i + 1, kind: "orta", dpi, filename: a.filename });
    });
  });
  return { issues, ready: !issues.some((x) => x.kind === "bos" || x.kind === "dusuk") };
}

// ---------- Müşteri önizlemesi (oturumsuz, paylaşım anahtarıyla) ----------
export async function getPublicAlbum(db: Db, tenantId: string, token: string) {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) throw new AppError(404, "not_found");
  const tenant = await getTenant(db, tenantId);
  if (!tenant) throw new AppError(404, "not_found");
  const { row, assets } = await withTenant(db, tenantId, async (tx) => {
    const a = await tx.query<Record<string, unknown>>("SELECT * FROM albums WHERE share_token = $1 AND status <> 'taslak'", [token]);
    if (!a.rows.length) throw new AppError(404, "not_found");
    const s = await tx.query<Record<string, unknown>>("SELECT * FROM album_assets WHERE album_id = $1", [a.rows[0].id]);
    return { row: a.rows[0], assets: s.rows };
  });
  const urls = new Map(await Promise.all(assets.map(async (x) => [String(x.id), { src: await readUrl(String(x.thumb_key ?? x.storage_key)), width: Number(x.width), height: Number(x.height) }] as const)));
  return {
    firm: tenant.name, title: String(row.title), clientName: String(row.client_name), size: row.size as AlbumSize, status: String(row.status),
    binding: { ...DEFAULT_BINDING, ...(row.binding as Binding) },
    // Fotoğraf kimlikleri yerine kısa süreli adres + piksel boyutu; kolaj ayarları olduğu gibi.
    spreads: (row.spreads as Spread[]).map((s) => ({ ...s, photos: s.photos.map((p) => (p && urls.has(p) ? p : null)) })),
    photos: Object.fromEntries(urls),
    spreadW: SIZES[row.size as AlbumSize].spreadW, spreadH: SIZES[row.size as AlbumSize].spreadH,
  };
}

export async function clientDecision(db: Db, tenantId: string, token: string, raw: unknown): Promise<"onaylandi" | "degisiklik"> {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) throw new AppError(404, "not_found");
  const b = (raw ?? {}) as Record<string, unknown>;
  const decision = b.decision === "approve" ? "onaylandi" : b.decision === "changes" ? "degisiklik" : null;
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 1000) : "";
  if (!decision) throw new AppError(422, "validation", ["decision"]);
  if (decision === "degisiklik" && note.length < 3) throw new AppError(422, "validation", ["note"]);
  await withTenant(db, tenantId, async (tx) => {
    const r = await tx.query("UPDATE albums SET status = $2, client_note = $3, updated_at = now() WHERE share_token = $1 AND status = 'musteride' RETURNING id", [token, decision, note]);
    if (!r.rows.length) throw new AppError(409, "not_awaiting");
    await audit(tx, tenantId, undefined, `album.client_${decision}`, String((r.rows[0] as { id: string }).id), {});
  });
  return decision;
}

// ---------- Teslim galerisinden aktarma ----------
// Müşterinin teslim bağlantısında seçtiği (ya da favorilediği) fotoğraflar albüm dosyalarına kopyalanır.
// Aynı fotoğraf ikinci kez aktarılmaz. Teslim galerisi önizleme boyutunda tuttuğu için DPI uyarısı çıkabilir.
export interface DeliveryOption { id: string; title: string; clientName: string; submittedAt: string | null; photoCount: number; selectedCount: number; favoriteCount: number; imported: number }
export type ImportWhich = "secilen" | "favori" | "hepsi";

export async function deliveryOptions(db: Db, tenantId: string, albumId: string): Promise<DeliveryOption[] | null> {
  await requireAlbumsModule(db, tenantId);
  let sessions;
  try { sessions = await listDeliverySessions(db, tenantId); } catch (err) { if (err instanceof AppError && err.status === 404) return null; throw err; }
  const imported = await withTenant(db, tenantId, async (tx) => {
    const a = await tx.query("SELECT 1 FROM albums WHERE id = $1", [albumId]);
    if (!a.rows.length) throw new AppError(404, "not_found");
    const r = await tx.query<{ session_id: string; n: number }>(
      `SELECT p.session_id, count(*)::int AS n FROM album_assets s JOIN delivery_photos p ON s.source_ref = 'delivery:' || p.id
       WHERE s.album_id = $1 GROUP BY p.session_id`, [albumId]);
    return new Map(r.rows.map((x) => [x.session_id, Number(x.n)]));
  });
  return sessions.map((s) => ({ id: s.id, title: s.title, clientName: s.clientName, submittedAt: s.submittedAt, photoCount: s.photoCount, selectedCount: s.selectedCount, favoriteCount: s.favoriteCount, imported: imported.get(s.id) ?? 0 }));
}

const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

export async function importFromDelivery(db: Db, tenantId: string, albumId: string, raw: unknown, actor?: string): Promise<{ imported: number; skipped: number }> {
  await requireAlbumsModule(db, tenantId);
  if (storageDriver() === "none") throw new AppError(503, "storage_not_configured");
  const b = (raw ?? {}) as Record<string, unknown>;
  const sessionId = typeof b.sessionId === "string" ? b.sessionId : "";
  const which: ImportWhich = b.which === "favori" || b.which === "hepsi" ? b.which : "secilen";
  if (!sessionId) throw new AppError(422, "validation", ["sessionId"]);
  if ((await deliveryOptions(db, tenantId, albumId)) === null) throw new AppError(404, "not_found");
  const { rows, title, existing, count } = await withTenant(db, tenantId, async (tx) => {
    const s = await tx.query<{ title: string }>("SELECT title FROM delivery_sessions WHERE id = $1", [sessionId]);
    if (!s.rows.length) throw new AppError(404, "not_found");
    const cond = which === "secilen" ? "AND selected" : which === "favori" ? "AND favorite" : "";
    const p = await tx.query<{ id: string; data: string }>(`SELECT id, data FROM delivery_photos WHERE session_id = $1 ${cond} ORDER BY created_at`, [sessionId]);
    const e = await tx.query<{ source_ref: string }>("SELECT source_ref FROM album_assets WHERE album_id = $1 AND source_ref IS NOT NULL", [albumId]);
    const n = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM album_assets WHERE album_id = $1", [albumId]);
    return { rows: p.rows, title: s.rows[0].title, existing: new Set(e.rows.map((x) => x.source_ref)), count: Number(n.rows[0].n) };
  });
  const todo = rows.filter((r) => !existing.has(`delivery:${r.id}`)).slice(0, Math.max(0, MAX_ASSETS - count));
  const base = title.replace(/[\r\n\\/]/g, "_").slice(0, 120) || "teslim";
  // Dosyaları depoya yaz (4 eşzamanlı), sonra kayıtları teslim sırasıyla tek işlemde ekle.
  const ready: Array<{ id: string; key: string; mime: string; bytes: number; width: number; height: number; ref: string; filename: string; order: number }> = [];
  const queue = todo.map((r, i) => ({ r, i }));
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
    for (let q = queue.shift(); q; q = queue.shift()) {
      const m = DATA_URL.exec(q.r.data);
      if (!m) continue;
      const buf = new Uint8Array(Buffer.from(m[2], "base64"));
      const dim = imageSize(buf);
      if (!dim) continue;
      const id = randomUUID();
      const key = `t/${tenantId}/album/${albumId}/${id}.${MIMES[m[1]]}`;
      try { await putObject(key, buf, m[1]); } catch { continue; }
      ready.push({ id, key, mime: m[1], bytes: buf.length, ...dim, ref: `delivery:${q.r.id}`, filename: `${base}-${String(q.i + 1).padStart(3, "0")}.${MIMES[m[1]]}`, order: q.i });
    }
  }));
  ready.sort((x, y) => x.order - y.order);
  if (ready.length) {
    await withTenant(db, tenantId, async (tx) => {
      for (const a of ready) {
        await tx.query(
          `INSERT INTO album_assets (id, tenant_id, album_id, storage_key, thumb_key, filename, mime, bytes, width, height, source_ref, created_at)
           VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8, $9, $10, clock_timestamp())`,
          [a.id, tenantId, albumId, a.key, a.filename, a.mime, a.bytes, a.width, a.height, a.ref],
        );
      }
      await tx.query("UPDATE albums SET updated_at = now() WHERE id = $1", [albumId]);
      await audit(tx, tenantId, actor, "album.import_delivery", albumId, { session: sessionId, which, count: ready.length });
    });
  }
  return { imported: ready.length, skipped: rows.length - ready.length };
}
