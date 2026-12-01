import { getModules } from "@/lib/modules";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { getStaffOverview } from "@/lib/staff-overview";
import { listMembers } from "@/lib/members";
import { PanelShell } from "@/components/panel-shell";
import { SECTORS, type SectorKey } from "@/lib/sectors";
import { StaffCards } from "./StaffCards";
import { PayrollPlans } from "./PayrollPlans";
import { listPlans } from "@/lib/payroll";

export const dynamic = "force-dynamic";

// Personel: çalışanların kartları, aktiflik, unvan ve hesap bağlantısı.
export default async function StaffPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/personel`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (!role) notFound();
  const tenant = await getTenant(db, tenantId);
  const modules = await getModules(db, tenantId);
  if (!tenant || !tenant.sector) notFound();
  const [overview, members] = await Promise.all([getStaffOverview(db, tenantId, role === "owner"), listMembers(db, tenantId)]);
  const plans = role === "owner" && modules.payroll ? await listPlans(db, tenantId) : [];

  return (
    <PanelShell
      tenantId={tenantId}
      tenantName={tenant.name}
      sectorLabel={SECTORS[tenant.sector as SectorKey]?.label ?? null}
      current="personel"
      modules={modules}
      role={role}
      publicHref={`/randevu/${tenant.sector}/${tenantId}`}
      title="Personel"
      hideTitle
    >
      <StaffCards tenantId={tenantId} staff={overview.rows} summary={overview.summary} members={members} isOwner={role === "owner"} payroll={Boolean(modules.payroll)} />
      {role === "owner" && modules.payroll && plans.length > 0 && (
        <section className="ks-card" style={{ marginTop: 8 }}>
          <header className="ks-card__head"><div><h2>Maaş ve prim planları</h2><p>Ödeme günü geldiğinde maaş ve prim kasaya gider olarak yazılır.</p></div></header>
          <PayrollPlans tenantId={tenantId} plans={plans} />
        </section>
      )}
    </PanelShell>
  );
}
