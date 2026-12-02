import { getDb } from "@/lib/db";
import { listAdminTenants } from "@/lib/admin-platform";
import { listAdminPackages } from "@/lib/admin";
import { TenantsTable } from "./TenantsTable";

export const dynamic = "force-dynamic";

// İşletmeler: firma kayıtları ve onaylar.
export default async function TenantsPage({ searchParams }: { searchParams: Promise<{ durum?: string }> }) {
  const db = getDb();
  const [tenants, packages] = await Promise.all([listAdminTenants(db), listAdminPackages(db)]);
  const { durum } = await searchParams;
  return (
    <>
      <div className="adm-head"><div><h1>İşletmeler</h1><p>Firma kayıtları ve onaylar. Onaylanmayan, reddedilen veya askıya alınan firmalar sitede listelenmez ve randevu almaz; panellerini kullanmaya devam ederler.</p></div></div>
      <TenantsTable tenants={tenants} packages={packages.map((p) => ({ id: p.id, name: p.name }))} initialStatus={durum ?? "all"} />
    </>
  );
}
