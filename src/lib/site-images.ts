import { randomUUID } from "node:crypto";
import { Db } from "./db";
import { AppError } from "./errors";
import { adminAudit, type Actor } from "./admin-audit";

// Site görselleri: yönetici JSON veri URL'si olarak yükler (tarayıcıda küçültülmüş), veritabanında saklanır,
// /api/site-image/<id> adresinden uzun süreli önbellekle sunulur. Görsel değişince yeni kimlik alır (eski adres hiç değişmez).
const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;
export const MAX_SITE_IMAGE = 3 * 1024 * 1024;

function sniff(b: Buffer): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export async function saveSiteImage(db: Db, actor: Actor, raw: unknown): Promise<{ id: string; url: string }> {
  const v = (raw as Record<string, unknown> | null)?.image;
  const m = typeof v === "string" && v.length < MAX_SITE_IMAGE * 1.4 ? DATA_URL.exec(v) : null;
  if (!m) throw new AppError(422, "validation", ["image"]);
  const data = Buffer.from(m[2], "base64");
  // İçerik bildirilen türle aynı olmalı (uzantı/başlık taklidi kabul edilmez).
  if (data.length === 0 || data.length > MAX_SITE_IMAGE || sniff(data) !== m[1]) throw new AppError(422, "validation", ["image"]);
  const id = randomUUID();
  await db.transaction(async (tx) => {
    await tx.query("INSERT INTO site_images (id, mime, data, bytes, created_by) VALUES ($1, $2, $3, $4, $5)", [id, m[1], data, data.length, actor.id]);
    await adminAudit(tx, actor, "site_image.upload", "site_image", id, `${m[1]} · ${Math.round(data.length / 1024)} KB`, null, { bytes: data.length });
  });
  return { id, url: `/api/site-image/${id}` };
}

export async function getSiteImage(db: Db, id: string): Promise<{ mime: string; data: Buffer } | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const r = await db.transaction((tx) => tx.query<{ mime: string; data: Uint8Array }>("SELECT mime, data FROM site_images WHERE id = $1", [id]));
  const x = r.rows[0];
  return x ? { mime: x.mime, data: Buffer.from(x.data) } : null;
}
