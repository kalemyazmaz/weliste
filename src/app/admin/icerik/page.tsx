import { getDb } from "@/lib/db";
import { getSiteSettings } from "@/lib/site";
import { ContentEditor } from "./ContentEditor";

export const dynamic = "force-dynamic";

export default async function ContentPage() {
  const s = await getSiteSettings(getDb());
  return (
    <>
      <div className="adm-head"><div><h1>Ön sayfa ve menüler</h1><p>Ana sayfanın metinleri, üst menü ve alt bilgi burada düzenlenir. Her bölüm ayrı kaydedilir. İçerik sayfalarına (Sayfalar) bağlantıyı /sayfa/adres biçiminde ekleyebilirsiniz.</p></div></div>
      <ContentEditor home={s.home} header={s.header} footer={s.footer} />
    </>
  );
}
