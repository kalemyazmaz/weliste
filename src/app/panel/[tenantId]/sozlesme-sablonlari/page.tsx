import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { getModules } from "@/lib/modules";
import { listTemplates } from "@/lib/contracts";
import { isSectorKey, SECTORS } from "@/lib/sectors";
import { PanelShell } from "@/components/panel-shell";
import { TemplateEditor } from "./TemplateEditor";

export const dynamic = "force-dynamic";

// Sözleşme şablonları: yalnızca işletme sahibi düzenler.
export default async function TemplatesPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/sozlesme-sablonlari`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (role !== "owner") notFound();
  const tenant = await getTenant(db, tenantId);
  if (!tenant) notFound();
  const [modules, templates] = await Promise.all([getModules(db, tenantId), listTemplates(db, tenantId)]);
  const sector = tenant.sector && isSectorKey(tenant.sector) ? tenant.sector : null;
  return (
    <PanelShell
      tenantId={tenantId}
      tenantName={tenant.name}
      sectorLabel={sector ? SECTORS[sector].label : null}
      current="sozlesme-sablonlari"
      publicHref={sector ? `/randevu/${sector}/${tenantId}` : null}
      role={role}
      modules={modules}
      title="Sözleşme şablonları"
    >
      <TemplateEditor tenantId={tenantId} initial={templates} />
    </PanelShell>
  );
}
