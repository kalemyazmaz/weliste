import { getDb } from "@/lib/db";
import { listAnnouncements } from "@/lib/admin-content";
import { AnnouncementsView } from "./AnnouncementsView";

export const dynamic = "force-dynamic";

// Bildirimler: işletme panellerinin üstünde görünen sistem duyuruları.
export default async function AnnouncementsPage() {
  const items = await listAnnouncements(getDb());
  return (
    <>
      <div className="adm-head"><div><h1>Bildirimler</h1><p>Sistem duyuruları işletme panellerinin üstünde bant olarak görünür (aynı anda en fazla 3). Tüm firmalara ya da tek bir kategoriye gönderebilir, başlangıç ve bitiş zamanı verebilirsiniz.</p></div></div>
      <AnnouncementsView items={items} />
    </>
  );
}
