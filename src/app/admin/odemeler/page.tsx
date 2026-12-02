import { getDb } from "@/lib/db";
import { listPayments, listCampaigns } from "@/lib/admin-billing";
import { listAdminTenants } from "@/lib/admin-platform";
import { listAdminPackages } from "@/lib/admin";
import { PaymentsView } from "./PaymentsView";

export const dynamic = "force-dynamic";

// Ödemeler: platform tahsilatları (firmalardan alınan abonelik ödemeleri, elle kayıt).
export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ firma?: string }> }) {
  const db = getDb();
  const { firma } = await searchParams;
  const [payments, tenants, packages, campaigns] = await Promise.all([listPayments(db, { tenantId: firma }), listAdminTenants(db), listAdminPackages(db), listCampaigns(db)]);
  return (
    <>
      <div className="adm-head"><div><h1>Ödemeler</h1><p>Firmalardan alınan abonelik ödemeleri. Online ödeme altyapısı bağlı olmadığı için tahsilatlar buradan elle kaydedilir; kampanya indirimi ve paket komisyonu otomatik hesaplanır.</p></div></div>
      <PaymentsView payments={payments} tenants={tenants.map((t) => ({ id: t.id, name: t.name, plan: t.plan, planEndsAt: t.planEndsAt }))} packages={packages.map((p) => ({ id: p.id, name: p.name, priceTl: p.priceTl, commissionPct: p.commissionPct }))}
        campaigns={campaigns.filter((c) => c.active).map((c) => ({ code: c.code, title: c.title, discountType: c.discountType, discountValue: c.discountValue, packages: c.packages }))} focus={firma ?? null} />
    </>
  );
}
