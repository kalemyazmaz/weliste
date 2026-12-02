import { getDb } from "@/lib/db";
import { listCampaigns } from "@/lib/admin-billing";
import { listAdminPackages } from "@/lib/admin";
import { CampaignsView } from "./CampaignsView";

export const dynamic = "force-dynamic";

// Kampanyalar: abonelik ödemesinde kullanılan promosyon kodları; isteğe bağlı olarak İşletmeler için sayfasında duyurulur.
export default async function CampaignsPage() {
  const db = getDb();
  const [campaigns, packages] = await Promise.all([listCampaigns(db), listAdminPackages(db)]);
  return (
    <>
      <div className="adm-head"><div><h1>Kampanyalar</h1><p>Abonelik ödemelerinde uygulanan promosyon kodları. Ödeme kaydında kod seçilince indirim otomatik düşülür; &quot;Sitede göster&quot; işaretli kampanyalar İşletmeler için sayfasında duyurulur.</p></div></div>
      <CampaignsView campaigns={campaigns} packages={packages.map((p) => ({ id: p.id, name: p.name }))} />
    </>
  );
}
