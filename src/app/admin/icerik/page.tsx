import { getDb } from "@/lib/db";
import { getSiteSettings } from "@/lib/site";
import { ContentEditor } from "./ContentEditor";

export const dynamic = "force-dynamic";

export default async function ContentPage() {
  const s = await getSiteSettings(getDb());
  return (
    <>
      <div className="adm-head"><div><h1>Ön sayfa ve menüler</h1><p>Ana sayfanın metinleri, üst menü ve alt bilgi burada düzenlenir. Her bölüm ayrı kaydedilir. İçerik sayfalarına (Sayfalar) bağlantıyı /sayfa/adres biçiminde ekleyebilirsiniz.</p></div></div>
      <div className="adm-card" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
        <div><strong>Ön yüz düzenleyici</strong><p className="adm-muted" style={{ margin: "4px 0 0" }}>Ana sayfayı sitenin üzerinde düzenleyin: metne tıklayıp yazın, görselleri değiştirin, bölümleri sürükleyip sıralayın ya da gizleyin. Orada değiştirilen metinler buradaki ana sayfa metinlerinin önüne geçer.</p></div>
        <div className="acts"><a className="adm-btn adm-btn--lg adm-btn--primary" href="/randevu?duzenle=1">Ana sayfayı düzenle →</a><a className="adm-btn adm-btn--lg" href="/admin/profil-sablonu">Profil sayfası şablonunu düzenle →</a></div>
      </div>
      <ContentEditor home={s.home} header={s.header} footer={s.footer} />
    </>
  );
}
