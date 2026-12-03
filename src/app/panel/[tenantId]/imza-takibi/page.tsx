import { listVenueContracts } from "@/lib/venue-contracts";
import { PanelShell } from "@/components/panel-shell";
import { contractPage } from "../sozlesmeler/access";
import { SignTracking } from "./SignTracking";

export const dynamic = "force-dynamic";

// İmza takibi: imza bekleyen ve kısmen imzalanan sözleşmeler; son 30 günde imzalananlar.
export default async function SignTrackingPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  const a = await contractPage(tenantId, "imza-takibi");
  const all = await listVenueContracts(a.db, tenantId, {});
  const waiting = all.filter((c) => (c.status === "imza_bekliyor" || c.status === "kismen_imzalandi") && !c.superseded);
  const recent = all.filter((c) => c.status === "imzalandi" && Date.now() - new Date(c.createdAt).getTime() < 30 * 86400000).slice(0, 20);
  return (
    <PanelShell tenantId={tenantId} tenantName={a.tenant.name} sectorLabel={a.sectorLabel} current="imza-takibi" modules={a.modules} role={a.role} publicHref={a.publicHref} title="İmza takibi">
      <SignTracking tenantId={tenantId} waiting={waiting} recent={recent} />
    </PanelShell>
  );
}
