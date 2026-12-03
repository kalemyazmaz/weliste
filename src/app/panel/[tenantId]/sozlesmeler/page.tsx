import { listVenueContracts } from "@/lib/venue-contracts";
import { PanelShell } from "@/components/panel-shell";
import { contractPage } from "./access";
import { ContractList } from "./ContractList";

export const dynamic = "force-dynamic";

export default async function ContractsPage({ params, searchParams }: { params: Promise<{ tenantId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { tenantId } = await params;
  const sp = await searchParams;
  const a = await contractPage(tenantId, "sozlesmeler");
  const filter = { from: sp.bas, to: sp.bit, q: sp.q, eventType: sp.tur, sign: sp.imza, status: sp.durum };
  const items = await listVenueContracts(a.db, tenantId, filter);
  return (
    <PanelShell tenantId={tenantId} tenantName={a.tenant.name} sectorLabel={a.sectorLabel} current="sozlesmeler" modules={a.modules} role={a.role} publicHref={a.publicHref} title="Sözleşmeler">
      <ContractList tenantId={tenantId} items={items} filter={{ bas: sp.bas ?? "", bit: sp.bit ?? "", q: sp.q ?? "", tur: sp.tur ?? "", imza: sp.imza ?? "", durum: sp.durum ?? "" }} />
    </PanelShell>
  );
}
