import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { getModules } from "@/lib/modules";
import { moduleAppliesTo } from "@/lib/module-catalog";
import { getVenueSettings, listMenuItems, listPackages } from "@/lib/venue-booking";
import { SECTORS, isSectorKey } from "@/lib/sectors";
import { PanelShell } from "@/components/panel-shell";
import { PackageManager } from "./PackageManager";

export const dynamic = "force-dynamic";

// Düğün salonu paketleri, menü kalemleri ve ödeme seçenekleri.
export default async function VenuePackagesPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/salon-paketleri`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (!role) notFound();
  const tenant = await getTenant(db, tenantId);
  if (!tenant || !tenant.sector || !isSectorKey(tenant.sector)) notFound();
  const modules = await getModules(db, tenantId);
  if (!moduleAppliesTo("venue_calendar", tenant.sector) || !modules.venue_calendar) notFound();
  const [menu, packages, settings] = await Promise.all([listMenuItems(db, tenantId), listPackages(db, tenantId), getVenueSettings(db, tenantId)]);

  return (
    <PanelShell tenantId={tenantId} tenantName={tenant.name} sectorLabel={SECTORS[tenant.sector].label} current="salon-paketleri" modules={modules} role={role} publicHref={`/randevu/${tenant.sector}/${tenantId}`} title="Paket ve menü">
      <PackageManager tenantId={tenantId} initialMenu={menu} initialPackages={packages} initialSettings={settings} canEdit={role === "owner"} />
    </PanelShell>
  );
}
