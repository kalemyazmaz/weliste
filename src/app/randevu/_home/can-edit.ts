import { cookies } from "next/headers";
import { getDb } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { SESSION_COOKIE } from "@/lib/http";

// Ön yüz düzenleme modu: yalnız yönetici ve ?duzenle=1 ile. Ziyaretçiler için ek sorgu ya da betik yok.
export async function canEditFront(flag: string | undefined): Promise<boolean> {
  if (flag !== "1") return false;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return Boolean(token && (await currentUser(getDb(), token))?.isAdmin);
}
