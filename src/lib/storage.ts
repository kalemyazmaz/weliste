import { createHmac, timingSafeEqual } from "node:crypto";
import { AwsClient } from "aws4fetch";

// Dosya depolama: Cloudflare R2 (S3 uyumlu). Tarayıcı dosyayı doğrudan R2'ye yükler; sunucu yalnızca
// kısa süreli imzalı adres üretir. R2 tanımlı değilse ve üretim ortamı değilse yerel disk (geliştirme) kullanılır.
//
// Ortam değişkenleri: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.
// Yerel geliştirme: LOCAL_STORAGE_DIR (varsayılan ~/weliste-dev-db/storage), imza anahtarı STORAGE_SIGNING_SECRET ya da DATABASE_URL'den türetilir.

export type Driver = "r2" | "local" | "none";
const UPLOAD_TTL = 15 * 60; // 15 dakika
const READ_TTL = 60 * 60; // 1 saat

function r2() {
  const { R2_ACCOUNT_ID: acc, R2_ACCESS_KEY_ID: id, R2_SECRET_ACCESS_KEY: secret, R2_BUCKET: bucket } = process.env;
  if (!acc || !id || !secret || !bucket) return null;
  return { client: new AwsClient({ accessKeyId: id, secretAccessKey: secret, service: "s3", region: "auto" }), base: `https://${acc}.r2.cloudflarestorage.com/${bucket}` };
}

export function storageDriver(): Driver {
  if (r2()) return "r2";
  return process.env.NODE_ENV === "production" && !process.env.ALLOW_LOCAL_STORAGE ? "none" : "local";
}

// Anahtar biçimi: t/<kiracı>/<alan>/<kimlik>/<dosya>. Yalnızca güvenli karakterler.
export function safeKey(key: string): boolean {
  return /^t\/[a-z0-9-]{1,80}\/[a-z-]{1,20}\/[a-zA-Z0-9-]{1,80}\/[a-zA-Z0-9._-]{1,120}$/.test(key) && !key.includes("..");
}

const encodeKey = (key: string) => key.split("/").map(encodeURIComponent).join("/");

// Yerel imza: anahtar + süre + yöntem için HMAC.
function localSecret(): string {
  return process.env.STORAGE_SIGNING_SECRET || createHmac("sha256", "weliste-local-storage").update(process.env.DATABASE_URL ?? "dev").digest("hex");
}
export function localSign(method: "PUT" | "GET", key: string, exp: number, maxBytes = 0): string {
  return createHmac("sha256", localSecret()).update(`${method}\n${key}\n${exp}\n${maxBytes}`).digest("base64url");
}
export function localVerify(method: "PUT" | "GET", key: string, exp: number, maxBytes: number, sig: string): boolean {
  if (!safeKey(key) || !Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
  const want = Buffer.from(localSign(method, key, exp, maxBytes));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
export function localDir(): string {
  return process.env.LOCAL_STORAGE_DIR || `${process.env.HOME ?? "."}/weliste-dev-db/storage`;
}

export async function uploadUrl(key: string, mime: string, maxBytes: number): Promise<{ url: string; headers: Record<string, string> }> {
  if (!safeKey(key)) throw new Error("bad key");
  const r = r2();
  if (r) {
    const signed = await r.client.sign(new Request(`${r.base}/${encodeKey(key)}?X-Amz-Expires=${UPLOAD_TTL}`, { method: "PUT", headers: { "Content-Type": mime } }), { aws: { signQuery: true } });
    return { url: signed.url, headers: { "Content-Type": mime } };
  }
  if (storageDriver() !== "local") throw new Error("storage not configured");
  const exp = Math.floor(Date.now() / 1000) + UPLOAD_TTL;
  return { url: `/api/storage/local?key=${encodeURIComponent(key)}&exp=${exp}&max=${maxBytes}&sig=${localSign("PUT", key, exp, maxBytes)}`, headers: { "Content-Type": mime } };
}

export async function readUrl(key: string, downloadName?: string): Promise<string> {
  const r = r2();
  if (r) {
    const disp = downloadName ? `&response-content-disposition=${encodeURIComponent(`attachment; filename="${downloadName.replace(/["\\\r\n]/g, "")}"`)}` : "";
    const signed = await r.client.sign(new Request(`${r.base}/${encodeKey(key)}?X-Amz-Expires=${READ_TTL}${disp}`, { method: "GET" }), { aws: { signQuery: true } });
    return signed.url;
  }
  const exp = Math.floor(Date.now() / 1000) + READ_TTL;
  return `/api/storage/local?key=${encodeURIComponent(key)}&exp=${exp}&max=0&sig=${localSign("GET", key, exp, 0)}${downloadName ? `&dl=${encodeURIComponent(downloadName)}` : ""}`;
}

// Yüklemenin gerçekten yapıldığını ve boyutunu doğrular.
export async function headObject(key: string): Promise<{ bytes: number } | null> {
  const r = r2();
  if (r) {
    const res = await r.client.fetch(`${r.base}/${encodeKey(key)}`, { method: "HEAD" });
    return res.ok ? { bytes: Number(res.headers.get("content-length") ?? 0) } : null;
  }
  const { stat } = await import("node:fs/promises");
  try { const s = await stat(`${localDir()}/${key}`); return { bytes: s.size }; } catch { return null; }
}

// Sunucudan doğrudan yazma (ör. teslim galerisinden albüme aktarma).
export async function putObject(key: string, body: Uint8Array, mime: string): Promise<void> {
  if (!safeKey(key)) throw new Error("bad key");
  const r = r2();
  if (r) {
    const res = await r.client.fetch(`${r.base}/${encodeKey(key)}`, { method: "PUT", headers: { "Content-Type": mime }, body: body as BodyInit });
    if (!res.ok) throw new Error(`put ${res.status}`);
    return;
  }
  if (storageDriver() !== "local") throw new Error("storage not configured");
  const { mkdir, writeFile } = await import("node:fs/promises");
  const { dirname } = await import("node:path");
  const path = `${localDir()}/${key}`;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, body);
}

export async function deleteObject(key: string): Promise<void> {
  if (!safeKey(key)) return;
  const r = r2();
  if (r) { await r.client.fetch(`${r.base}/${encodeKey(key)}`, { method: "DELETE" }); return; }
  const { rm } = await import("node:fs/promises");
  await rm(`${localDir()}/${key}`, { force: true });
}
