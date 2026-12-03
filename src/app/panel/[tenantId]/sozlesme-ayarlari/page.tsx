import { getContractSettings, listClauses } from "@/lib/venue-contracts";
import { PanelShell } from "@/components/panel-shell";
import { contractPage } from "../sozlesmeler/access";
import { ContractSettingsForm } from "./ContractSettingsForm";

export const dynamic = "force-dynamic";

export default async function ContractSettingsPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  const a = await contractPage(tenantId, "sozlesme-ayarlari", true);
  const [settings, clauses] = await Promise.all([getContractSettings(a.db, tenantId), listClauses(a.db, tenantId)]);
  return (
    <PanelShell tenantId={tenantId} tenantName={a.tenant.name} sectorLabel={a.sectorLabel} current="sozlesme-ayarlari" modules={a.modules} role={a.role} publicHref={a.publicHref} title="Sözleşme ayarları">
      <ContractSettingsForm tenantId={tenantId} initial={settings} clauses={clauses} />
    </PanelShell>
  );
}
