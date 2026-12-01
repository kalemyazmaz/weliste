import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { localDir, localVerify, storageDriver } from "@/lib/storage";

// Yerel geliştirme deposu (R2 yokken). Yalnızca imzalı ve süresi geçmemiş isteklere yanıt verir; üretimde kapalıdır.
const MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", tif: "image/tiff", tiff: "image/tiff" };

function params(req: Request) {
  const u = new URL(req.url);
  return { key: u.searchParams.get("key") ?? "", exp: Number(u.searchParams.get("exp")), max: Number(u.searchParams.get("max") ?? 0), sig: u.searchParams.get("sig") ?? "", dl: u.searchParams.get("dl") };
}

export async function PUT(req: Request) {
  if (storageDriver() !== "local") return new Response("Kapalı", { status: 404 });
  const p = params(req);
  if (!localVerify("PUT", p.key, p.exp, p.max, p.sig)) return new Response("İmza geçersiz", { status: 403 });
  const body = Buffer.from(await req.arrayBuffer());
  if (!body.length || (p.max > 0 && body.length > p.max)) return new Response("Boyut geçersiz", { status: 413 });
  const path = `${localDir()}/${p.key}`;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, body);
  return new Response(null, { status: 200 });
}

export async function GET(req: Request) {
  if (storageDriver() !== "local") return new Response("Kapalı", { status: 404 });
  const p = params(req);
  if (!localVerify("GET", p.key, p.exp, 0, p.sig)) return new Response("İmza geçersiz", { status: 403 });
  try {
    const data = await readFile(`${localDir()}/${p.key}`);
    const ext = p.key.split(".").pop()?.toLowerCase() ?? "";
    return new Response(new Uint8Array(data), { headers: { "Content-Type": MIME[ext] ?? "application/octet-stream", "Cache-Control": "private, max-age=3600", ...(p.dl ? { "Content-Disposition": `attachment; filename="${p.dl.replace(/["\\\r\n]/g, "")}"` } : {}) } });
  } catch {
    return new Response("Bulunamadı", { status: 404 });
  }
}
