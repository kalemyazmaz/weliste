import { Db, withTenant } from "./db";
import { AppError } from "./errors";

// Personel yetki anahtarları (sahip, personel kaydında açar/kapatır). Sahip her zaman her şeyi görür.
// - viewAll: diğer personelin randevularını takvimde YALNIZCA görür (değiştiremez; yazma uçları kapsamı korur).
// - finance: kasa ve raporlara erişir, gelir/gider ekler. Personel ödemeleri ve hakedişler yine yalnızca sahiptedir.
// - hidePhones: müşteri telefonları bu personele maskeli gösterilir.
export interface StaffPerms { owner: boolean; staffId: string | null; viewAll: boolean; finance: boolean; hidePhones: boolean }

const OWNER: StaffPerms = { owner: true, staffId: null, viewAll: true, finance: true, hidePhones: false };
const NONE: StaffPerms = { owner: false, staffId: null, viewAll: false, finance: false, hidePhones: false };

export async function permsFor(db: Db, tenantId: string, userId: string, role: string | null | undefined): Promise<StaffPerms> {
  if (role === "owner") return OWNER;
  if (!role) return NONE;
  const r = await withTenant(db, tenantId, (tx) => tx.query<{ id: string; view_all: boolean; finance: boolean; hide_phones: boolean; active: boolean }>(
    "SELECT id, view_all, finance, hide_phones, active FROM staff WHERE user_id = $1", [userId]));
  const s = r.rows[0];
  if (!s || !s.active) return NONE;
  return { owner: false, staffId: String(s.id), viewAll: Boolean(s.view_all), finance: Boolean(s.finance), hidePhones: Boolean(s.hide_phones) };
}

export async function assertFinance(db: Db, tenantId: string, userId: string, role: string): Promise<StaffPerms> {
  const p = await permsFor(db, tenantId, userId, role);
  if (!p.finance) throw new AppError(403, "forbidden");
  return p;
}

export { maskPhone } from "./phone-mask";
