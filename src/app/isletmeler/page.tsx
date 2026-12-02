import type { Metadata } from "next";
import Link from "next/link";
import { RandevuHeader } from "@/components/randevu-shell";
import { SiteFooter } from "@/components/site-footer";
import { getDb } from "@/lib/db";
import { listAdminPackages } from "@/lib/admin";
import { publicCampaigns } from "@/lib/admin-billing";
import { MODULES } from "@/lib/module-catalog";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "İşletmeler için Weliste",
  description: "Randevu, sözleşme, fotoğraf seçimi, albüm tasarımı, baskı dosyası ve kasa: fotoğraf stüdyonuzu tek panelden yönetin.",
};

// İşletmeler için tanıtım sayfası (fotoğraf stüdyoları odaklı, Stitch ekran 21'in düzeni). Yalnızca sistemde gerçekten olan özellikler anlatılır;
// fiyatlar yönetim panelindeki etkin paketlerden gelir.

const FEATURES = [
  { tag: "Albüm", title: "Albüm tasarımı ve sayfa çevirmeli önizleme", text: "Fotoğrafları yükleyin, açılımları hazır yerleşimlerle dizin, kapak ve cilt seçin. Çift bağlantıdan albümü sayfa sayfa çevirir; onaylar ya da notla değişiklik ister.", big: true },
  { tag: "Baskı", title: "Baskı kontrolü ve TIFF dosyası", text: "Her kutunun baskı çözünürlüğü (DPI) hesaplanır, boş ve düşük çözünürlüklü kareler listelenir. Açılımlar 300 DPI, 3 mm taşma paylı TIFF olarak indirilir." },
  { tag: "Seçim", title: "Galeri ve fotoğraf seçimi", text: "Çifte hesap açtırmadan özel bağlantı gönderin. Albüm karelerini seçer, favorilerini işaretler, rötuş notu bırakır." },
  { tag: "Takvim", title: "Randevu ve takvim", text: "Gün, hafta, ay ve liste görünümü; sürükleyerek taşıma, kapora ve bakiye takibi. Takviminizi Google veya Apple takvimine bağlayın." },
  { tag: "Sözleşme", title: "Sözleşme şablonları", text: "Kendi şablonlarınızı yazın; müşteri, tarih ve tutar alanları otomatik dolsun, yazdırılmaya hazır çıksın." },
  { tag: "Kasa", title: "Kasa, hakediş ve raporlar", text: "Gelir-gider, tahsilat ve personel hakedişi tek yerde. Randevu, müşteri, personel ve kasa raporlarını Excel olarak indirin." },
];

const STEPS = [
  { title: "Stüdyonuzu açın", text: "Ücretsiz hesap açın, sektör olarak fotoğrafçıyı seçin; firma sayfanız ve paneliniz hazır." },
  { title: "Hizmet ve ekibi ekleyin", text: "Paketlerinizi, fiyatlarınızı ve ekip üyelerinizi girin; müşteriler sitenizden randevu ve teklif istesin." },
  { title: "İlk galeriyi gönderin", text: "Fotoğrafları yükleyin, seçim bağlantısını çifte iletin; seçilen karelerle albümü tasarlayıp onaya gönderin." },
];

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);

export default async function StudioLanding() {
  const db = getDb();
  const [allPackages, campaigns] = await Promise.all([listAdminPackages(db), publicCampaigns(db)]);
  const packages = allPackages.filter((p) => p.active);
  // Önce fotoğrafçıya özel özellikler, sonra genel olanlar.
  const photoMods = MODULES.filter((m) => (m.sectors as string[]).includes("fotografci")).sort((a, b) => a.sectors.length - b.sectors.length);
  const featured = packages.length >= 3 ? 1 : -1;

  return (
    <>
      <RandevuHeader />
      <main id="icerik" className="sl">
        <section className="sl-hero">
          <div className="container sl-hero__in">
            <p className="sl-eyebrow">Fotoğraf stüdyoları ve düğün fotoğrafçıları için</p>
            <h1>Zamansız hikâyeler, <em>düzenli</em> stüdyo yönetimi.</h1>
            <p className="sl-lead">Randevular, sözleşmeler, çiftin fotoğraf seçimi, albüm tasarımı ve baskı dosyası, kasa ve ekip hakedişi tek panelde.</p>
            <div className="sl-ctas">
              <Link href="/kayit" className="btn btn--primary">Ücretsiz hesap aç</Link>
              <a href="#ozellikler" className="btn btn--ghost">Özellikleri incele</a>
            </div>
            <ul className="sl-facts" aria-label="Kısaca">
              <li>Kurulum gerekmez, tarayıcıda çalışır</li>
              <li>Çift hesap açmadan seçim yapar</li>
              <li>Albüm dosyaları bulut depolamada</li>
            </ul>
          </div>

          <div className="container">
            <div className="sl-app" aria-label="Albüm düzenleyici örnek görünümü" role="img">
              <div className="sl-app__bar"><i /><i /><i /><span>weliste.vercel.app · Albümler</span></div>
              <div className="sl-app__body">
                <aside className="sl-app__nav" aria-hidden="true">
                  <b>Atölye</b><span>Özet</span><span>Randevular</span><span>Müşteriler</span><span className="is-on">Albümler</span><span>Fotoğraf teslimi</span><span>Gelir / Gider</span>
                </aside>
                <div className="sl-app__stage" aria-hidden="true">
                  <p className="sl-app__meta"><span className="sl-pill">Müşteri onayında</span> 30×60 panoramik · açılım 6 / 12</p>
                  <div className="sl-spread">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/randevu/hero-hall-jpg.jpg" alt="" />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/randevu/legant-table-setting-with-white-floral-centerpiece.jpg" alt="" />
                    <span className="sl-dpi">312 DPI</span><span className="sl-dpi sl-dpi--r">286 DPI</span>
                  </div>
                  <div className="sl-strip">{Array.from({ length: 8 }, (_, i) => <i key={i} className={i === 5 ? "is-on" : ""} />)}</div>
                </div>
                <aside className="sl-app__side" aria-hidden="true">
                  <div className="sl-note"><b>Çiftin notu</b><span>“6. açılımdaki büyük kareyi sona alalım.”</span></div>
                  <div className="sl-check"><b>Baskı kontrolü</b><span>12 açılım · 0 boş kutu</span><span>Tümü 250 DPI üzerinde</span></div>
                  <span className="sl-btn">TIFF indir</span>
                </aside>
              </div>
            </div>
            <p className="sl-caption">Örnek görünüm. Ekrandaki bilgiler temsilidir.</p>
          </div>
        </section>

        <section className="sl-sec container sl-two">
          <div>
            <p className="sl-eyebrow">Stüdyo için</p>
            <h2>Operasyonun tamamı tek yerde</h2>
            <ul className="sl-list">
              <li>Randevu, kapora ve kalan bakiye takibi</li>
              <li>Teklif talepleri ve müsaitlik sihirbazı</li>
              <li>Albüm mizanpajı, baskı kontrolü ve TIFF çıktısı</li>
              <li>Ekip görevleri, maaş, prim ve hakediş</li>
            </ul>
          </div>
          <div>
            <p className="sl-eyebrow">Çift için</p>
            <h2>Kolay ve keyifli bir deneyim</h2>
            <ul className="sl-list">
              <li>Hesap açmadan, telefondan fotoğraf seçimi</li>
              <li>Favoriler ve kare bazında rötuş notu</li>
              <li>Albümü sayfa çevirerek inceleme ve onay</li>
              <li>Firma sayfasından randevu ve teklif isteme</li>
            </ul>
          </div>
        </section>

        <section id="ozellikler" className="sl-sec sl-sec--tint">
          <div className="container">
            <p className="sl-eyebrow">Neler var</p>
            <h2 className="sl-h2">Fotoğrafçılığa odaklanın, gerisini panel taşısın</h2>
            <div className="sl-bento">
              {FEATURES.map((f) => (
                <article key={f.title} className={`sl-card${f.big ? " sl-card--big" : ""}`}>
                  <span className="sl-tag">{f.tag}</span>
                  <h3>{f.title}</h3>
                  <p>{f.text}</p>
                  {f.big && (
                    <div className="sl-book" aria-hidden="true">
                      <div className="sl-book__cover"><span>A &amp; M</span><small>2027</small></div>
                      <div className="sl-book__page" />
                    </div>
                  )}
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="sl-sec container">
          <p className="sl-eyebrow">Başlangıç</p>
          <h2 className="sl-h2">Üç adımda stüdyonuz hazır</h2>
          <ol className="sl-steps">
            {STEPS.map((s, i) => (
              <li key={s.title}><b>{i + 1}</b><h3>{s.title}</h3><p>{s.text}</p></li>
            ))}
          </ol>
        </section>

        {packages.length > 0 && (
          <section className="sl-sec sl-sec--tint" id="paketler">
            <div className="container">
              <p className="sl-eyebrow">Paketler</p>
              <h2 className="sl-h2">Stüdyonuza uygun paket</h2>
              {campaigns.length > 0 && (
                <div className="sl-promos">
                  {campaigns.map((c) => (
                    <div key={c.id} className="sl-promo">
                      <strong>{c.title}</strong>
                      <span>{c.discountType === "percent" ? `%${c.discountValue} indirim` : `${TL(c.discountValue)} indirim`}{c.packages.length ? ` · ${c.packages.map((id) => allPackages.find((p) => p.id === id)?.name ?? id).join(", ")}` : ""}{c.endsOn ? ` · son gün ${new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long" }).format(new Date(`${c.endsOn}T12:00:00Z`))}` : ""}</span>
                      {c.description && <p>{c.description}</p>}
                      <code>Kod: {c.code}</code>
                    </div>
                  ))}
                </div>
              )}
              <div className="sl-plans">
                {packages.map((p, i) => {
                  const mods = photoMods.filter((m) => p.modules.includes(m.key));
                  return (
                    <article key={p.id} className={`sl-plan${i === featured ? " is-featured" : ""}`}>
                      {i === featured && <span className="sl-plan__flag">En çok tercih edilen</span>}
                      <h3>{p.name}</h3>
                      <p className="sl-price">{p.priceTl > 0 ? <>{TL(p.priceTl)}<small> / ay</small></> : "Ücretsiz"}</p>
                      <ul>{mods.slice(0, 7).map((m) => <li key={m.key}>{m.label}</li>)}{mods.length > 7 && <li>ve {mods.length - 7} özellik daha</li>}</ul>
                      <Link href="/kayit" className={`btn ${i === featured ? "btn--primary" : "btn--ghost"}`}>Başla</Link>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        <section className="sl-sec container">
          <div className="sl-cta">
            <h2>Stüdyonuzu bugün taşıyın</h2>
            <p>Hesap açmak ücretsiz. Firma sayfanız, randevu takviminiz ve albüm araçlarınız birkaç dakikada hazır.</p>
            <div className="sl-ctas">
              <Link href="/kayit" className="btn sl-cta__btn">Hemen başlayın</Link>
              <Link href="/randevu/fotografci" className="btn btn--ghost sl-cta__ghost">Fotoğrafçıları görün</Link>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
