import { getDb } from "@/lib/db";
import { listAdminTenants } from "@/lib/admin-platform";
import { listAdminPackages } from "@/lib/admin";
import { SubscriptionsTable } from "./SubscriptionsTable";

export const dynamic = "force-dynamic";

// Abonelikler: firma üyelikleri (paket, durum, başlangıç, bitiş). Her değişiklik işlem kaydına yazılır.
export default async function SubscriptionsPage({ searchParams }: { searchParams: Promise<{ firma?: string }> }) {
  const db = getDb();
  const [tenants, packages] = await Promise.all([listAdminTenants(db), listAdminPackages(db)]);
  const { firma } = await searchParams;
  return (
    <>
      <div className="adm-head"><div><h1>Abonelikler</h1><p>Firma üyelikleri. Paket değiştiğinde firmanın açık modülleri hemen paket kapsamına göre güncellenir. Kim, ne zaman, neyi değiştirdi bilgisi işlem kayıtlarında tutulur.</p></div></div>
      <SubscriptionsTable tenants={tenants} packages={packages.map((p) => ({ id: p.id, name: p.name, priceTl: p.priceTl }))} focus={firma ?? null} />
    </>
  );
}
