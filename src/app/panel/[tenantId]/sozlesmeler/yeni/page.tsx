import { getContractSettings, listContractableReservations, listContractTemplates } from "@/lib/venue-contracts";
import { PanelShell } from "@/components/panel-shell";
import { contractPage } from "../access";
import { NewContract } from "./NewContract";

export const dynamic = "force-dynamic";

// Sözleşme oluştur: rezervasyon seçilir; müşteri ve rezervasyon bilgileri mevcut kayıtlardan aktarılır.
export default async function NewContractPage({ params, searchParams }: { params: Promise<{ tenantId: string }>; searchParams: Promise<{ rezervasyon?: string }> }) {
  const { tenantId } = await params;
  const { rezervasyon } = await searchParams;
  const a = await contractPage(tenantId, "sozlesmeler/yeni");
  const [reservations, templates, settings] = await Promise.all([listContractableReservations(a.db, tenantId), listContractTemplates(a.db, tenantId), getContractSettings(a.db, tenantId)]);
  return (
    <PanelShell tenantId={tenantId} tenantName={a.tenant.name} sectorLabel={a.sectorLabel} current="sozlesme-olustur" modules={a.modules} role={a.role} publicHref={a.publicHref} title="Sözleşme oluştur">
      <NewContract tenantId={tenantId} reservations={reservations} templates={templates.filter((t) => t.status === "aktif").map((t) => ({ id: t.id, title: t.title, eventType: t.eventType, isDefault: t.isDefault, version: t.version }))}
        defaultMethod={settings.defaultSignMethod} preselect={rezervasyon ?? null} isOwner={a.isOwner} />
    </PanelShell>
  );
}
