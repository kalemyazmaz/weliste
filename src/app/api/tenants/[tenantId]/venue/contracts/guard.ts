import type { Db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { requireMember } from "@/lib/http";
import { assertCan } from "@/lib/permissions";
import { permsFor } from "@/lib/staff-perms";

// Sözleşmeler: işletme sahibi ve kasa yetkili personel. Şablon, madde ve ayarlar: yalnızca sahip.
export async function contractUser(db: Db, req: Request, tenantId: string): Promise<{ userId: string; role: string }> {
  const { userId, role } = await requireMember(db, req, tenantId);
  const p = await permsFor(db, tenantId, userId, role);
  if (!p.finance) throw new AppError(403, "forbidden");
  return { userId, role };
}
export async function contractOwner(db: Db, req: Request, tenantId: string, write: boolean): Promise<{ userId: string; role: string }> {
  const m = write ? await requireMember(db, req, tenantId) : await contractUser(db, req, tenantId);
  if (write) assertCan(m.role, "manage_catalog");
  return m;
}
export const pdfResponse = (bytes: Uint8Array, name: string, download: boolean, mime = "application/pdf") =>
  new Response(Buffer.from(bytes), { headers: {
    "content-type": mime, "cache-control": "private, no-store", "x-content-type-options": "nosniff",
    "content-disposition": `${download ? "attachment" : "inline"}; filename="${name.replace(/[^\w.-]/g, "_")}"`,
  } });
