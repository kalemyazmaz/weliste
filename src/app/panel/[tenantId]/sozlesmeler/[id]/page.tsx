import { notFound } from "next/navigation";
import { AppError } from "@/lib/errors";
import { getContractSettings, getVenueContract } from "@/lib/venue-contracts";
import { PanelShell } from "@/components/panel-shell";
import { contractPage } from "../access";
import { ContractDetailView } from "./ContractDetailView";

export const dynamic = "force-dynamic";

export default async function ContractDetailPage({ params }: { params: Promise<{ tenantId: string; id: string }> }) {
  const { tenantId, id } = await params;
  const a = await contractPage(tenantId, `sozlesmeler/${id}`);
  const item = await getVenueContract(a.db, tenantId, id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const settings = await getContractSettings(a.db, tenantId);
  return (
    <PanelShell tenantId={tenantId} tenantName={a.tenant.name} sectorLabel={a.sectorLabel} current="sozlesmeler" modules={a.modules} role={a.role} publicHref={a.publicHref} title={`Sözleşme ${item.no}`} hideTitle>
      <ContractDetailView tenantId={tenantId} c={item} footer={settings.footerText} />
    </PanelShell>
  );
}
