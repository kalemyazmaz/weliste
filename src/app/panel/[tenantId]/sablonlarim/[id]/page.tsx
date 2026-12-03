import { notFound } from "next/navigation";
import { withTenant } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { clauseLibrary, getContractSettings, getContractTemplate } from "@/lib/venue-contracts";
import { PanelShell } from "@/components/panel-shell";
import { contractPage } from "../../sozlesmeler/access";
import { TemplateEditor } from "./TemplateEditor";

export const dynamic = "force-dynamic";

export default async function TemplateEditorPage({ params }: { params: Promise<{ tenantId: string; id: string }> }) {
  const { tenantId, id } = await params;
  const a = await contractPage(tenantId, `sablonlarim/${id}`, true);
  const tpl = await getContractTemplate(a.db, tenantId, id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const [library, settings] = await Promise.all([clauseLibrary(a.db, tenantId), getContractSettings(a.db, tenantId)]);
  const prof = await withTenant(a.db, tenantId, (tx) => tx.query<{ address: string | null; phone: string | null; logo: string | null }>("SELECT address, phone, logo FROM tenant_profiles LIMIT 1"));
  const p = prof.rows[0];
  const logo = settings.logo ?? (p?.logo && /^data:image\/(png|jpe?g);base64,/.test(p.logo) ? p.logo : null);
  return (
    <PanelShell tenantId={tenantId} tenantName={a.tenant.name} sectorLabel={a.sectorLabel} current="sablonlarim" modules={a.modules} role={a.role} publicHref={a.publicHref} title="Şablon düzenleyici" hideTitle>
      <TemplateEditor tenantId={tenantId} tpl={tpl} library={library} business={{ name: a.tenant.name, address: p?.address ?? "", phone: p?.phone ?? "", logo }} footer={settings.footerText} />
    </PanelShell>
  );
}
