import Link from "next/link";
import { Fragment } from "react";
import { cookies } from "next/headers";
import { RandevuHeader } from "@/components/randevu-shell";
import { getDb } from "@/lib/db";
import { SECTOR_PHOTO } from "@/lib/sector-photos";
import { type SectorKey } from "@/lib/sectors";
import { SiteFooter } from "@/components/site-footer";
import { getSiteSettings } from "@/lib/site";
import { publicSectors } from "@/lib/admin-platform";
import { getHomeData } from "@/lib/home-data";
import { currentUser } from "@/lib/auth";
import { SESSION_COOKIE } from "@/lib/http";
import { SECTION_LABEL, TEXT_DEFAULTS, richParts, textMax, type HomeSectionId } from "@/lib/home-layout";
import { HeroSearch } from "./_home/HeroSearch";
import { VendorTabs } from "./_home/VendorTabs";
import { Planner } from "./_home/Planner";
import { HomeEditor } from "./_home/HomeEditor";

export const dynamic = "force-dynamic";

const num = (n: number) => n.toLocaleString("tr-TR");
const Ico = ({ d }: { d: string }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const I = {
  check: "M20 6 9 17l-5-5", heart: "M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6c-2.5 4.5-9.5 9-9.5 9z",
  store: "M3 9l1.5-5h15L21 9M4 9v11h16V9M3 9h18M9 20v-6h6v6", star: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z",
  map: "M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14", grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
};
const HERO_BG = "/randevu/hero-hall-jpg.jpg";

// Ön yüz düzenleme modu: yalnız yönetici ve ?duzenle=1 ile. Ziyaretçiler için ek sorgu ya da betik yok.
async function canEdit(flag: string | undefined): Promise<boolean> {
  if (flag !== "1") return false;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return Boolean(token && (await currentUser(getDb(), token))?.isAdmin);
}

// Ana sayfa: arama, kategori vitrini, öne çıkan firmalar, planlayıcı, gerçek sayılar ve yorumlar, iki yönlü çağrı.
// Bölüm sırası, metinler ve görseller yönetici ön yüz düzenleyicisinden (site ayarı "homeLayout") gelir.
export default async function RandevuIndex({ searchParams }: { searchParams: Promise<{ duzenle?: string }> }) {
  const db = getDb();
  const edit = await canEdit((await searchParams).duzenle);
  const [site, sectors] = await Promise.all([getSiteSettings(db), publicSectors(db)]);
  const data = await getHomeData(db, sectors.map((s) => s.key));
  const H = site.home;
  const L = site.homeLayout;
  const runtime: Record<string, string> = {
    "hero.title": H.heroTitle, "hero.text": H.heroText, "vendors.title": `${H.newTitle || "Yayındaki firmalar"} *sizi bekliyor*`, "cta.b.text": H.ctaText, "cta.b.btn": H.ctaButton,
    ...Object.fromEntries(sectors.map((s) => [`cat.${s.key}.title`, s.label])),
  };
  // Düzenlenebilir metin: düzenleme modunda tıklanabilir işaretli alan, normalde düz metin.
  const T = (k: string) => {
    const def = runtime[k] ?? TEXT_DEFAULTS[k] ?? "";
    const raw = L.texts[k] ?? def;
    const node = richParts(raw).map((p, i) => (p.em ? <em key={i}>{p.text}</em> : p.text));
    return edit ? <span data-ek={k} data-raw={raw} data-def={def} data-max={textMax(k)}>{node}</span> : <>{node}</>;
  };
  const img = (k: string, def: string) => L.images[k] ?? def;
  const ImgBtn = ({ k, def, cls = "" }: { k: string; def: string; cls?: string }) => (edit ? <button type="button" className={`hm-edimg ${cls}`} data-eimg={k} data-def={def}>Görseli değiştir</button> : null);
  const coverOf = (k: string) => img(`cat.${k}`, SECTOR_PHOTO[k as SectorKey]?.src ?? "");
  const covers = Object.fromEntries(sectors.map((s) => [s.key, coverOf(s.key)]).filter(([, v]) => v)) as Record<string, string>;
  const secList = sectors.map((s) => ({ key: s.key, label: L.texts[`cat.${s.key}.title`] ?? s.label, count: data.bySector[s.key]?.count ?? 0 }));
  const stats = [
    data.total > 0 && { icon: I.store, value: num(data.total), label: "Yayındaki firma" },
    { icon: I.grid, value: num(sectors.length), label: "Hizmet kategorisi" },
    data.cityCount > 0 && { icon: I.map, value: num(data.cityCount), label: "Firma bulunan il" },
    data.avgRating !== null && { icon: I.star, value: data.avgRating.toLocaleString("tr-TR"), label: `Ortalama puan · ${num(data.reviewCount)} yorum` },
  ].filter(Boolean) as Array<{ icon: string; value: string; label: string }>;

  const SECTIONS: Record<HomeSectionId, React.ReactNode> = {
    hero: (
      <section className="hm-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="hm-hero__bg" src={img("hero.bg", HERO_BG)} data-ei="hero.bg" alt="" aria-hidden="true" />
        <ImgBtn k="hero.bg" def={HERO_BG} cls="hm-edimg--hero" />
        <div className="container hm-hero__in">
          <div className="hm-hero__main">
            {data.total > 0 && <p className="hm-pill hm-rise"><span aria-hidden="true">●</span> {num(data.total)} firma yayında</p>}
            <h1 className="hm-h1 hm-rise hm-d1">{T("hero.title")}</h1>
            <p className="hm-hero__lead hm-rise hm-d2">{T("hero.text")}</p>
            <div className="hm-rise hm-d3"><HeroSearch sectors={secList.map((s) => ({ key: s.key, label: s.label }))} /></div>
          </div>
          <aside className="hm-hero__side hm-rise hm-d2" aria-label="Öne çıkanlar">
            {data.topRated.length > 0 && (
              <div className="hm-glass">
                <p className="hm-glass__t"><span className="hm-glass__ico"><Ico d={I.star} /></span><span><b>{T("hero.sideTitle")}</b><small>{T("hero.sideSub")}</small></span></p>
                <ul>{data.topRated.map((c) => (
                  <li key={c.tenantId}><Link href={`/randevu/${c.sector}/${c.tenantId}`}><span><b>{c.name}</b><small>{secList.find((s) => s.key === c.sector)?.label} · {c.city}</small></span><span className="hm-rate">★ {c.rating.average.toLocaleString("tr-TR")} <small>({c.rating.count})</small></span></Link></li>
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
    ),
    cats: (
      <section className="hm-sec">
        <div className="container hm-stack">
          <div className="hm-head">
            <div><p className="hm-eyebrow">{T("cats.eyebrow")}</p><h2 className="hm-h2">{T("cats.title")}</h2></div>
            <p className="hm-lead hm-head__aside">{T("cats.lead")}</p>
          </div>
          <div className="hm-cats">
            {sectors.map((s, i) => {
              const info = data.bySector[s.key] ?? { count: 0, names: [] };
              const photo = SECTOR_PHOTO[s.key as SectorKey];
              const src = coverOf(s.key);
              return (
                <Link key={s.key} href={`/randevu/${s.key}`} className={`hm-cat${i === 0 || (i === sectors.length - 1 && (sectors.length + 1) % 3 === 2) ? " hm-cat--wide" : ""}`} style={{ ["--i" as string]: i }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {src ? <img src={src} alt={photo?.alt ?? s.label} loading="lazy" data-ei={`cat.${s.key}`} /> : <span className="hm-cat__ph" aria-hidden="true" />}
                  <span className="hm-cat__shade" aria-hidden="true" />
                  <span className="hm-cat__count">{info.count > 0 ? `${num(info.count)} firma` : "Yakında"}</span>
                  <ImgBtn k={`cat.${s.key}`} def={photo?.src ?? ""} />
                  <span className="hm-cat__body">
                    <b>{T(`cat.${s.key}.title`)}</b>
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
    ),
    vendors: data.cards.length > 0 ? (
      <section className="hm-sec hm-sec--tint">
        <div className="container hm-stack">
          <div className="hm-head">
            <div><p className="hm-eyebrow">{T("vendors.eyebrow")}</p><h2 className="hm-h2">{T("vendors.title")}</h2></div>
            <Link href={`/randevu/${sectors[0]?.key ?? "dugun-salonu"}`} className="hm-more">{T("vendors.more")}</Link>
          </div>
          <VendorTabs cards={data.cards} sectors={secList.map((s) => ({ key: s.key, label: s.label }))} covers={covers} />
        </div>
      </section>
    ) : null,
    planner: (
      <section className="hm-sec">
        <div className="container"><Planner sectors={secList} intro={<>
          <p className="hm-eyebrow">{T("planner.eyebrow")}</p>
          <h2 className="hm-h2">{T("planner.title")}</h2>
          <p className="hm-lead">{T("planner.lead")}</p>
        </>} /></div>
      </section>
    ),
    stats: (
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
    ),
    cta: (
      <section className="hm-sec">
        <div className="container hm-stack">
          <div className="hm-head hm-head--center"><p className="hm-eyebrow">{T("cta.eyebrow")}</p><h2 className="hm-h2">{T("cta.title")}</h2></div>
          <div className="hm-two">
            <article className="hm-two__card hm-two__card--dark">
              <span className="hm-two__ico"><Ico d={I.heart} /></span>
              <h3>{T("cta.a.title")}</h3>
              <p>{T("cta.a.text")}</p>
              <ul><li><Ico d={I.check} />{T("cta.a.l1")}</li><li><Ico d={I.check} />{T("cta.a.l2")}</li><li><Ico d={I.check} />{T("cta.a.l3")}</li></ul>
              <a href="#icerik" className="hm-btn hm-btn--pink">{T("cta.a.btn")} <span aria-hidden="true">→</span></a>
            </article>
            <article className="hm-two__card">
              <span className="hm-two__ico hm-two__ico--light"><Ico d={I.store} /></span>
              <h3>{T("cta.b.title")}</h3>
              <p>{T("cta.b.text")}</p>
              <ul><li><Ico d={I.check} />{T("cta.b.l1")}</li><li><Ico d={I.check} />{T("cta.b.l2")}</li><li><Ico d={I.check} />{T("cta.b.l3")}</li></ul>
              <Link href="/isletmeler" className="hm-btn hm-btn--teal">{T("cta.b.btn")} <span aria-hidden="true">→</span></Link>
              <p className="hm-muted">Kayıt: <Link href="/kayit">ücretsiz hesap oluşturun</Link></p>
            </article>
          </div>
        </div>
      </section>
    ),
  };

  return (
    <>
      <RandevuHeader />
      <main id="icerik" className={`hm${edit ? " hm--edit" : ""}`}>
        {L.sections.map(({ id, hidden }, i) => {
          if (!edit) return hidden ? null : <Fragment key={id}>{SECTIONS[id]}</Fragment>;
          // Düzenleme modunda gizli bölümler soluk gösterilir; sıra CSS "order" ile canlı değişir.
          return (
            <div key={id} className={`hm-edsec${hidden ? " is-hidden" : ""}`} data-sec={id} style={{ order: i }}>
              <div className="hm-edbar" role="toolbar" aria-label={`${SECTION_LABEL[id]} bölümü`}>
                <span className="hm-edbar__grip" draggable data-drag={id} title="Sürükleyip bırakın">⠿ {SECTION_LABEL[id]}</span>
                <button type="button" data-act="up" title="Yukarı taşı">↑</button>
                <button type="button" data-act="down" title="Aşağı taşı">↓</button>
                <button type="button" data-act="toggle">{hidden ? "Göster" : "Gizle"}</button>
              </div>
              {SECTIONS[id] ?? <p className="hm-edempty">{SECTION_LABEL[id]}: şu an gösterilecek veri yok (yayındaki firma olunca görünür).</p>}
            </div>
          );
        })}
        <SiteFooter />
      </main>
      {edit && <HomeEditor initial={L} />}
    </>
  );
}
