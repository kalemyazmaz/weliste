import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { getModules } from "@/lib/modules";
import { getProfile } from "@/lib/workspace";
import { PublicPreview } from "../ayarlar/PublicPreview";
import { getBusinessProfile } from "@/lib/business-profile";
import { listServices } from "@/lib/workspace";
import { isSectorKey, SECTORS } from "@/lib/sectors";
import { PanelShell } from "@/components/panel-shell";
import { PublishCard } from "./PublishCard";
import { BusinessProfileEditor } from "./BusinessProfileEditor";
import { fitStyle } from "@/lib/image-fit";

export const dynamic = "force-dynamic";

// İşletme profili (görünen kısım): yalnızca sahip düzenler.
export default async function BusinessProfilePage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/isletme-profili`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (!role || role !== "owner") notFound();
  const tenant = await getTenant(db, tenantId);
  if (!tenant || !tenant.sector || !isSectorKey(tenant.sector)) notFound();
  const profile = await getBusinessProfile(db, tenantId);
  if (!profile) notFound();
  const services = await listServices(db, tenantId);
  const [modules, wp] = await Promise.all([getModules(db, tenantId), getProfile(db, tenantId)]);

  return (
    <PanelShell
      tenantId={tenantId}
      tenantName={tenant.name}
      sectorLabel={SECTORS[tenant.sector].label}
      current="isletme-profili"
      role={role}
      publicHref={`/randevu/${tenant.sector}/${tenantId}`}
      title="İşletme profili"
      hideTitle
    >
      <div className="bp">
      <header className="ap-head">
        <div className="ap-head__text">
          <p className="ap-eyebrow"><span className="cr-tag">Marka &amp; Profil</span><i aria-hidden="true" />{wp.published ? "Yayında" : "Yayında değil"}</p>
          <h1 className="ap-title">İşletme Profili</h1>
          <p className="cr-desc">Müşterilerin firma sayfanızda gördüğü logo, kapak, tanıtım, galeri ve yorumlar.</p>
        </div>
        <div className="ap-head__actions"><a className="ap-sync" href={`/randevu/${tenant.sector}/${tenantId}`} target="_blank" rel="noopener noreferrer"><span>Müşteri sayfasını aç ↗</span></a></div>
      </header>
      <div className="bp-layout">
      <div className="bp-main">
      <PublishCard tenantId={tenantId} published={wp.published} publicHref={`/randevu/${tenant.sector}/${tenantId}`} serviceCount={services.length} />
      <BusinessProfileEditor tenantId={tenantId} profile={profile} serviceCount={services.length} />
      {modules.preview !== false && (
        <section style={{ display: "grid", gap: 12, marginTop: 20 }}>
          <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Müşteri sayfası önizlemesi</h2>
          <p className="muted" style={{ margin: 0 }}>Müşterilerin randevu alırken gördüğü sayfa. Profil ve hizmet değişikliklerinden sonra sayfayı yenileyin.</p>
          <PublicPreview src={`/randevu/${tenant.sector}/${tenantId}`} published={wp.published} />
        </section>
      )}
      </div>
      <aside className="bp-aside">
        <section className="ks-card bp-live">
          <header className="ks-card__head"><div><h2>Müşteri görünümü</h2><p>Sektör listesindeki firma kartınız</p></div></header>
          <div className="bp-card">
            <div className="bp-card__cover">{profile.cover && <img src={profile.cover} alt="" style={fitStyle(profile.coverFit)} />}</div>
            <div className="bp-card__body">
              <span className="bp-card__logo">{profile.logo ? <img src={profile.logo} alt="" style={fitStyle(profile.logoFit)} /> : profile.name.charAt(0)}</span>
              {profile.rating.count > 0 && <span className="bp-card__rate">★ {profile.rating.average.toFixed(1)} · {profile.rating.count} yorum</span>}
              <strong>{profile.name}</strong>
              <small>{SECTORS[tenant.sector].label}{profile.city ? ` · ${profile.city}` : ""}</small>
              {wp.description && <p>{wp.description.slice(0, 140)}{wp.description.length > 140 ? "…" : ""}</p>}
              {profile.amenities.length > 0 && <span className="bp-card__chips">{profile.amenities.slice(0, 3).map((a) => <span key={a}>{a}</span>)}</span>}
              <span className="bp-card__btns"><span className="bp-card__btn is-primary">Randevu al</span><span className="bp-card__btn">WhatsApp</span></span>
            </div>
          </div>
          <a className="bp-live__link" href={`/randevu/${tenant.sector}/${tenantId}`} target="_blank" rel="noopener noreferrer">Müşteri sayfasını yeni sekmede aç ↗</a>
        </section>
        <section className="ks-card">
          <header className="ks-card__head"><div><h2>Bildirimler ve hatırlatmalar</h2><p>Müşterilere giden otomatik mesajlar</p></div></header>
          <div className="bp-rule"><span><strong>WhatsApp hatırlatmaları</strong><small>Yaklaşan randevular için hatırlatma kuyruğu</small></span><b className={modules.reminders ? "is-on" : ""}>{modules.reminders ? "Açık" : "Kapalı"}</b></div>
          <div className="bp-rule"><span><strong>Takvim aboneliği</strong><small>Randevular telefon takviminize gelir</small></span><a href={`/panel/${tenantId}/ayarlar#takvim`}>Ayarla</a></div>
          <div className="bp-rule"><span><strong>Yorum onayı</strong><small>Yeni yorumlar onayınızdan sonra yayınlanır</small></span><b className="is-on">Açık</b></div>
          <a className="bp-live__link" href={`/panel/${tenantId}/ayarlar#ozellikler`}>Özellikleri yönet →</a>
        </section>
      </aside>
      </div>
      </div>
    </PanelShell>
  );
}
