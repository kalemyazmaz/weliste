import Link from "next/link";
import { RandevuHeader } from "@/components/randevu-shell";
import { getDb } from "@/lib/db";
import { SECTOR_PHOTO } from "@/lib/sector-photos";
import { type SectorKey } from "@/lib/sectors";
import { SiteFooter } from "@/components/site-footer";
import { getSiteSettings } from "@/lib/site";
import { publicSectors } from "@/lib/admin-platform";
import { getHomeData } from "@/lib/home-data";
import { HeroSearch } from "./_home/HeroSearch";
import { VendorTabs } from "./_home/VendorTabs";
import { Planner } from "./_home/Planner";

export const dynamic = "force-dynamic";

const num = (n: number) => n.toLocaleString("tr-TR");
const Ico = ({ d }: { d: string }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const I = {
  check: "M20 6 9 17l-5-5", heart: "M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6c-2.5 4.5-9.5 9-9.5 9z",
  store: "M3 9l1.5-5h15L21 9M4 9v11h16V9M3 9h18M9 20v-6h6v6", star: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z",
  map: "M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14", grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
};

// Ana sayfa: arama, kategori vitrini, öne çıkan firmalar, planlayıcı, gerçek sayılar ve yorumlar, iki yönlü çağrı.
export default async function RandevuIndex() {
  const db = getDb();
  const [site, sectors] = await Promise.all([getSiteSettings(db), publicSectors(db)]);
  const data = await getHomeData(db, sectors.map((s) => s.key));
  const H = site.home;
  const covers = Object.fromEntries(Object.entries(SECTOR_PHOTO).map(([k, v]) => [k, v!.src])) as Record<string, string>;
  const secList = sectors.map((s) => ({ key: s.key, label: s.label, count: data.bySector[s.key]?.count ?? 0 }));
  // Kategori vitrini: ilk kart geniş (bento düzeni).
  const stats = [
    data.total > 0 && { icon: I.store, value: num(data.total), label: "Yayındaki firma" },
    { icon: I.grid, value: num(sectors.length), label: "Hizmet kategorisi" },
    data.cityCount > 0 && { icon: I.map, value: num(data.cityCount), label: "Firma bulunan il" },
    data.avgRating !== null && { icon: I.star, value: data.avgRating.toLocaleString("tr-TR"), label: `Ortalama puan · ${num(data.reviewCount)} yorum` },
  ].filter(Boolean) as Array<{ icon: string; value: string; label: string }>;

  return (
    <>
      <RandevuHeader />
      <main id="icerik" className="hm">
        {/* 1. Giriş ve arama */}
        <section className="hm-hero">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="hm-hero__bg" src="/randevu/hero-hall-jpg.jpg" alt="" aria-hidden="true" />
          <div className="container hm-hero__in">
            <div className="hm-hero__main">
              {data.total > 0 && <p className="hm-pill hm-rise"><span aria-hidden="true">●</span> {num(data.total)} firma yayında</p>}
              <h1 className="hm-h1 hm-rise hm-d1">{H.heroTitle}</h1>
              <p className="hm-hero__lead hm-rise hm-d2">{H.heroText}</p>
              <div className="hm-rise hm-d3"><HeroSearch sectors={sectors.map((s) => ({ key: s.key, label: s.label }))} /></div>
            </div>
            <aside className="hm-hero__side hm-rise hm-d2" aria-label="Öne çıkanlar">
              {data.topRated.length > 0 && (
                <div className="hm-glass">
                  <p className="hm-glass__t"><span className="hm-glass__ico"><Ico d={I.star} /></span><span><b>En yüksek puanlılar</b><small>Müşteri yorumlarına göre</small></span></p>
                  <ul>{data.topRated.map((c) => (
                    <li key={c.tenantId}><Link href={`/randevu/${c.sector}/${c.tenantId}`}><span><b>{c.name}</b><small>{sectors.find((s) => s.key === c.sector)?.label} · {c.city}</small></span><span className="hm-rate">★ {c.rating.average.toLocaleString("tr-TR")} <small>({c.rating.count})</small></span></Link></li>
                  ))}</ul>
                </div>
              )}
              <div className="hm-glass-row">
                <div className="hm-glass hm-glass--sm"><Ico d={I.store} /><b>{num(data.total)}</b><small>Yayındaki firma</small></div>
                <div className="hm-glass hm-glass--sm"><Ico d={I.grid} /><b>{num(sectors.length)}</b><small>Kategori</small></div>
              </div>
            </aside>
          </div>
        </section>

        {/* 2. Kategoriler */}
        <section className="hm-sec">
          <div className="container hm-stack">
            <div className="hm-head">
              <div><p className="hm-eyebrow">Kategoriler</p><h2 className="hm-h2">Ne <em>arıyorsunuz?</em></h2></div>
              <p className="hm-lead hm-head__aside">Kategorinin üzerine gelin; yayındaki firmaları ve sayısını görün.</p>
            </div>
            <div className="hm-cats">
              {sectors.map((s, i) => {
                const info = data.bySector[s.key] ?? { count: 0, names: [] };
                const photo = SECTOR_PHOTO[s.key as SectorKey];
                return (
                  <Link key={s.key} href={`/randevu/${s.key}`} className={`hm-cat${i === 0 || (i === sectors.length - 1 && (sectors.length + 1) % 3 === 2) ? " hm-cat--wide" : ""}`} style={{ ["--i" as string]: i }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {photo ? <img src={photo.src} alt={photo.alt} loading="lazy" /> : <span className="hm-cat__ph" aria-hidden="true" />}
                    <span className="hm-cat__shade" aria-hidden="true" />
                    <span className="hm-cat__count">{info.count > 0 ? `${num(info.count)} firma` : "Yakında"}</span>
                    <span className="hm-cat__body">
                      <b>{s.label}</b>
                      <span className="hm-cat__more">
                        {info.names.length > 0 ? info.names.map((n) => <small key={n}>{n}</small>) : <small>{s.intro}</small>}
                      </span>
                      <span className="hm-cat__go">{s.listingNoun} <span aria-hidden="true">→</span></span>
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>

        {/* 3. Öne çıkan firmalar */}
        {data.cards.length > 0 && (
          <section className="hm-sec hm-sec--tint">
            <div className="container hm-stack">
              <div className="hm-head">
                <div><p className="hm-eyebrow">Firmalar</p><h2 className="hm-h2">{H.newTitle || "Yayındaki firmalar"} <em>sizi bekliyor</em></h2></div>
                <Link href={`/randevu/${sectors[0]?.key ?? "dugun-salonu"}`} className="hm-more">Tüm firmalar →</Link>
              </div>
              <VendorTabs cards={data.cards} sectors={sectors.map((s) => ({ key: s.key, label: s.label }))} covers={covers} />
            </div>
          </section>
        )}

        {/* 4. Planlayıcı */}
        <section className="hm-sec">
          <div className="container"><Planner sectors={secList} /></div>
        </section>

        {/* 5. Gerçek sayılar ve yorumlar */}
        <section className="hm-dark">
          <div className="container hm-stack">
            <ul className="hm-stats">
              {stats.map((s) => <li key={s.label}><span className="hm-stats__ico"><Ico d={s.icon} /></span><b>{s.value}</b><small>{s.label}</small></li>)}
            </ul>
            {data.reviews.length > 0 && (
              <ul className="hm-quotes">
                {data.reviews.map((r, i) => (
                  <li key={i}>
                    <span className="hm-quotes__stars" aria-label={`${r.rating} yıldız`}>{"★".repeat(r.rating)}</span>
                    <blockquote>“{r.body}”</blockquote>
                    <p><b>{r.customerName}</b><small>{r.firm} hakkında · {r.city}</small></p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* 6. İki yönlü çağrı */}
        <section className="hm-sec">
          <div className="container hm-stack">
            <div className="hm-head hm-head--center"><p className="hm-eyebrow">İki yol</p><h2 className="hm-h2">Siz <em>hangisisiniz?</em></h2></div>
            <div className="hm-two">
              <article className="hm-two__card hm-two__card--dark">
                <span className="hm-two__ico"><Ico d={I.heart} /></span>
                <h3>Evleniyorum</h3>
                <p>Tarihinizi, ilinizi ve bütçenizi seçin; uygun firmaları karşılaştırıp doğrudan teklif isteyin.</p>
                <ul><li><Ico d={I.check} />Ücretsiz, üyelik gerekmez</li><li><Ico d={I.check} />İl ve bütçeye göre filtreleme</li><li><Ico d={I.check} />Firmayla doğrudan iletişim</li></ul>
                <a href="#icerik" className="hm-btn hm-btn--pink">Firma aramaya başla <span aria-hidden="true">→</span></a>
              </article>
              <article className="hm-two__card">
                <span className="hm-two__ico hm-two__ico--light"><Ico d={I.store} /></span>
                <h3>Düğün firmasıyım</h3>
                <p>{H.ctaText}</p>
                <ul><li><Ico d={I.check} />Bölgenizdeki çiftlere görünün</li><li><Ico d={I.check} />Randevu, sözleşme ve kasa tek panelde</li><li><Ico d={I.check} />Yorumlarınızı ve galerinizi sergileyin</li></ul>
                <Link href="/isletmeler" className="hm-btn hm-btn--teal">{H.ctaButton} <span aria-hidden="true">→</span></Link>
                <p className="hm-muted">Kayıt: <Link href="/kayit">ücretsiz hesap oluşturun</Link></p>
              </article>
            </div>
          </div>
        </section>

        <SiteFooter />
      </main>
    </>
  );
}
