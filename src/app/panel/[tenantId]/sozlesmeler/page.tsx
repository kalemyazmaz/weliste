import { getContractSettings, listContractableReservations, listContractTemplates, listVenueContracts } from "@/lib/venue-contracts";
import { PanelShell } from "@/components/panel-shell";
import { contractPage } from "./access";
import { ContractList } from "./ContractList";

export const dynamic = "force-dynamic";

// Sözleşmeler: liste ve filtreler; "Sözleşme oluştur" aynı sayfada açılan bölümdür (?yeni=1 ya da ?rezervasyon=<id>).
export default async function ContractsPage({ params, searchParams }: { params: Promise<{ tenantId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { tenantId } = await params;
  const sp = await searchParams;
  const a = await contractPage(tenantId, "sozlesmeler");
  const filter = { from: sp.bas, to: sp.bit, q: sp.q, eventType: sp.tur, sign: sp.imza, status: sp.durum, docType: sp.belge };
  const [items, reservations, templates, settings] = await Promise.all([
    listVenueContracts(a.db, tenantId, filter), listContractableReservations(a.db, tenantId), listContractTemplates(a.db, tenantId), getContractSettings(a.db, tenantId),
  ]);
  return (
    <PanelShell tenantId={tenantId} tenantName={a.tenant.name} sectorLabel={a.sectorLabel} current="sozlesmeler" modules={a.modules} role={a.role} publicHref={a.publicHref} title="Sözleşmeler">
      <ContractList tenantId={tenantId} items={items} filter={{ bas: sp.bas ?? "", bit: sp.bit ?? "", q: sp.q ?? "", tur: sp.tur ?? "", imza: sp.imza ?? "", durum: sp.durum ?? "", belge: sp.belge ?? "" }}
        create={{
          open: sp.yeni === "1" || Boolean(sp.rezervasyon), preselect: sp.rezervasyon ?? null, reservations, defaultMethod: settings.defaultSignMethod, isOwner: a.isOwner,
          templates: templates.filter((t) => t.status === "aktif").map((t) => ({ id: t.id, title: t.title, docType: t.docType, eventType: t.eventType, isDefault: t.isDefault, version: t.version })),
        }} />
    </PanelShell>
  );
}
