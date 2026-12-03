import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { getModules } from "@/lib/modules";
import { moduleAppliesTo } from "@/lib/module-catalog";
import { permsFor } from "@/lib/staff-perms";
import { SECTORS, isSectorKey } from "@/lib/sectors";

// Sözleşme sayfaları: düğün salonu + modül açık + sahip ya da kasa yetkili personel (ownerOnly: yalnızca sahip).
export async function contractPage(tenantId: string, path: string, ownerOnly = false) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/${path}`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (!role) notFound();
  const tenant = await getTenant(db, tenantId);
  if (!tenant || !tenant.sector || !isSectorKey(tenant.sector)) notFound();
  const modules = await getModules(db, tenantId);
  if (!moduleAppliesTo("venue_contracts", tenant.sector) || !modules.venue_contracts) notFound();
  const perms = await permsFor(db, tenantId, user.id, role);
  if (!perms.finance || (ownerOnly && role !== "owner")) notFound();
  return { db, user, role, tenant, modules, sectorLabel: SECTORS[tenant.sector].label, publicHref: `/randevu/${tenant.sector}/${tenantId}`, isOwner: role === "owner" };
}
