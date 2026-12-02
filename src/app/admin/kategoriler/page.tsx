import { getDb } from "@/lib/db";
import { listSectorSettings } from "@/lib/admin-platform";
import { SectorEditor } from "./SectorEditor";

export const dynamic = "force-dynamic";

// Kategoriler: hizmet sektörlerinin sitedeki adı, açıklaması, sırası ve görünürlüğü.
export default async function SectorsPage() {
  const sectors = await listSectorSettings(getDb());
  return (
    <>
      <div className="adm-head"><div><h1>Kategoriler</h1><p>Hizmet sektörlerinin sitede görünen adı, açıklaması ve sırası. Pasif kategori menüde ve ana sayfada görünmez, sayfası açılmaz ve yeni kayıtta seçilemez; mevcut firmalar panellerini kullanmaya devam eder. Yeni bir sektör eklemek, o sektöre özel modüller gerektirdiği için yazılım geliştirmesiyle yapılır.</p></div></div>
      <SectorEditor sectors={sectors} />
    </>
  );
}
