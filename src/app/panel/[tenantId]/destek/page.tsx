import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { getModules } from "@/lib/modules";
import { listTenantTickets } from "@/lib/support";
import { getSiteSettings } from "@/lib/site";
import { isSectorKey, SECTORS } from "@/lib/sectors";
import { PanelShell } from "@/components/panel-shell";
import { SupportClient } from "./SupportClient";

export const dynamic = "force-dynamic";

// Destek: işletme ekibi Weliste'ye talep açar ve yazışır.
export default async function SupportPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/destek`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (!role) notFound();
  const tenant = await getTenant(db, tenantId);
  if (!tenant) notFound();
  const [modules, tickets, site] = await Promise.all([getModules(db, tenantId), listTenantTickets(db, tenantId), getSiteSettings(db)]);
  const sector = tenant.sector && isSectorKey(tenant.sector) ? tenant.sector : null;
  return (
    <PanelShell tenantId={tenantId} tenantName={tenant.name} sectorLabel={sector ? SECTORS[sector].label : null} current="destek" modules={modules} role={role} publicHref={sector ? `/randevu/${sector}/${tenantId}` : null} title="Destek">
      <SupportClient tenantId={tenantId} initial={tickets} contact={{ email: site.general.contactEmail, phone: site.general.contactPhone }} />
    </PanelShell>
  );
}
