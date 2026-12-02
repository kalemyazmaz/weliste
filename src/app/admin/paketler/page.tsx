import { getDb } from "@/lib/db";
import { listAdminPackages } from "@/lib/admin";
import { PackageCards } from "./PackageCards";

export const dynamic = "force-dynamic";

export default async function PackagesPage() {
  const items = await listAdminPackages(getDb());
  return (
    <>
      <div className="adm-head"><div><h1>Paketler</h1><p>Her paketin adı, fiyatı ve dahil olduğu modüller. Bir modül pakette yoksa o paketteki işletmelerde görünmez. Komisyon oranları Komisyonlar sayfasındadır.</p></div></div>
      <PackageCards items={items} />
    </>
  );
}
