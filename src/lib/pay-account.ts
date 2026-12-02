import { Db, withTenant } from "./db";
import { AppError } from "./errors";
import { audit } from "./service";

// Stüdyo tahsilat hesabı (havale/EFT için IBAN). Sahip ayarlardan girer; ekip müşteri finans ekranında görür.
export interface PayAccount { iban: string; holder: string; bank: string }
export const EMPTY_PAY: PayAccount = { iban: "", holder: "", bank: "" };

// IBAN doğrulama (ISO 13616, mod 97). Yalnızca Türkiye IBAN'ı (TR + 24 hane) kabul edilir.
export function normalizeIban(v: unknown): string | null {
  const s = (typeof v === "string" ? v : "").replace(/\s+/g, "").toUpperCase();
  if (s === "") return "";
  if (!/^TR\d{24}$/.test(s)) return null;
  const moved = s.slice(4) + s.slice(0, 4);
  const digits = moved.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of digits) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1 ? s : null;
}

export const formatIban = (iban: string) => iban.replace(/(.{4})/g, "$1 ").trim();

export async function getPayAccount(db: Db, tenantId: string): Promise<PayAccount> {
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<{ pay_iban: string; pay_holder: string; pay_bank: string }>("SELECT pay_iban, pay_holder, pay_bank FROM tenant_profiles");
    const x = r.rows[0];
    return x ? { iban: x.pay_iban, holder: x.pay_holder, bank: x.pay_bank } : EMPTY_PAY;
  });
}

export async function savePayAccount(db: Db, tenantId: string, raw: unknown, actor?: string): Promise<PayAccount> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const iban = normalizeIban(b.iban);
  const holder = typeof b.holder === "string" ? b.holder.trim() : "";
  const bank = typeof b.bank === "string" ? b.bank.trim() : "";
  const bad: string[] = [];
  if (iban === null) bad.push("iban");
  if (holder.length > 120) bad.push("holder");
  if (bank.length > 60) bad.push("bank");
  if (iban && !holder) bad.push("holder");
  if (bad.length) throw new AppError(422, "validation", bad);
  await withTenant(db, tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO tenant_profiles (tenant_id, pay_iban, pay_holder, pay_bank) VALUES ($1, $2, $3, $4)
       ON CONFLICT (tenant_id) DO UPDATE SET pay_iban = EXCLUDED.pay_iban, pay_holder = EXCLUDED.pay_holder, pay_bank = EXCLUDED.pay_bank, updated_at = now()`,
      [tenantId, iban, holder, bank],
    );
    await audit(tx, tenantId, actor, "profile.pay_account", tenantId, { iban: iban ? `${iban.slice(0, 4)}…${iban.slice(-4)}` : "", bank });
  });
  return { iban: iban as string, holder, bank };
}
