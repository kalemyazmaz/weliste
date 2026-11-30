import { getDb } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { readJson, requireMember, route } from "@/lib/http";
import { AppError } from "@/lib/errors";
import { IMPORT_TYPES, importRows, parseUpload, type ImportType } from "@/lib/excel";

type Ctx = { params: Promise<{ tenantId: string }> };
const MAX_BYTES = 2 * 1024 * 1024;

// Excel içe aktarma. Gövde: { tur, deneme, file: base64 .xlsx }. deneme=true önce kontrol eder, yazmaz. Yalnızca sahip.
export async function POST(req: Request, ctx: Ctx) {
  return route(async () => {
    const { tenantId } = await ctx.params;
    const db = getDb();
    const { userId, role } = await requireMember(db, req, tenantId);
    assertCan(role, "view_ledger");
    const b = ((await readJson(req)) ?? {}) as { tur?: unknown; deneme?: unknown; file?: unknown };
    const tur = b.tur as ImportType;
    if (!IMPORT_TYPES.includes(tur)) throw new AppError(422, "validation", ["tur"]);
    if (typeof b.file !== "string" || !b.file) throw new AppError(422, "validation", ["file"]);
    const bytes = Buffer.from(b.file, "base64");
    if (bytes.length === 0 || bytes.length > MAX_BYTES) throw new AppError(422, "validation", ["file_size"]);
    // .xlsx bir ZIP dosyasıdır: "PK" imzası denetlenir.
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new AppError(422, "validation", ["file"]);
    const rows = await parseUpload(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, tur);
    const result = await importRows(db, tenantId, tur, rows, { dryRun: b.deneme === true, actor: userId });
    return Response.json(result);
  });
}
