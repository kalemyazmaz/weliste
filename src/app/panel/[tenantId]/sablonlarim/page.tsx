import { listContractTemplates } from "@/lib/venue-contracts";
import { PanelShell } from "@/components/panel-shell";
import { contractPage } from "../sozlesmeler/access";
import { TemplateList } from "./TemplateList";

export const dynamic = "force-dynamic";

export default async function TemplatesPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  const a = await contractPage(tenantId, "sablonlarim", true);
  const items = await listContractTemplates(a.db, tenantId);
  return (
    <PanelShell tenantId={tenantId} tenantName={a.tenant.name} sectorLabel={a.sectorLabel} current="sablonlarim" modules={a.modules} role={a.role} publicHref={a.publicHref} title="Şablonlarım">
      <TemplateList tenantId={tenantId} items={items.map(({ layout: _l, ...t }) => t)} />
    </PanelShell>
  );
}
