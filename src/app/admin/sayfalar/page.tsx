import { getDb } from "@/lib/db";
import { listPages } from "@/lib/admin-content";
import { PagesView } from "./PagesView";

export const dynamic = "force-dynamic";

// Sayfalar: /sayfa/<adres> altında yayınlanan içerik sayfaları (hakkımızda, SSS, sözleşmeler…).
export default async function PagesAdmin() {
  const pages = await listPages(getDb());
  return (
    <>
      <div className="adm-head"><div><h1>Sayfalar</h1><p>İçerik sayfaları /sayfa/&lt;adres&gt; altında yayınlanır. Üst menü veya alt bilgiye bağlantı eklemek için Ön sayfa ve menüler bölümünü kullanın.</p></div></div>
      <PagesView pages={pages} />
    </>
  );
}
