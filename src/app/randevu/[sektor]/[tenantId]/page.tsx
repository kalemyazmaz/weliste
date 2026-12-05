import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { RandevuHeader } from "@/components/randevu-shell";
import { SiteFooter } from "@/components/site-footer";
import { getDb } from "@/lib/db";
import { getBookingPage } from "@/lib/booking-public";
import { getPublicBusinessPage } from "@/lib/business-profile";
import { isSectorKey, SECTORS } from "@/lib/sectors";
import { LIGHT_PAGE } from "@/components/light-page";
import { fitStyle } from "@/lib/image-fit";
import { venueMenuLabel } from "@/lib/venue-catalog";
import { getSiteSettings } from "@/lib/site";
import { DEFAULT_PROFILE_LAYOUT, PROFILE_LABEL, PROFILE_TEXTS, richParts, type ProfileSectionId } from "@/lib/home-layout";
import { BookingForm } from "./BookingForm";
import { ReviewForm } from "./ReviewForm";
import { InquiryForm } from "./InquiryForm";
import { BookingCard, PickButton, ShareButton, type PickService } from "./ProfileClient";
import { HomeEditor } from "../../_home/HomeEditor";
import { canEditFront } from "../../_home/can-edit";
import { FirmContentEditor } from "../../_home/FirmContentEditor";

export const dynamic = "force-dynamic";

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const DAY = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
const DAY_S = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
const initials = (s: string) => s.trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toLocaleUpperCase("tr-TR")).join("");
const MONTH = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: "Europe/Istanbul" });

// "Pzt–Cmt 09:00–20:00" gibi kısa çalışma saati özeti (aynı saatli ardışık günler birleşir).
function hoursSummary(days: Array<{ open: number; close: number } | null> | null): string {
  if (!days) return "";
  const order = [1, 2, 3, 4, 5, 6, 0];
  const out: string[] = [];
  for (let i = 0; i < order.length; ) {
    const h = days[order[i]];
    let j = i;
    while (j + 1 < order.length && JSON.stringify(days[order[j + 1]]) === JSON.stringify(h)) j++;
    if (h) out.push(`${DAY_S[order[i]]}${j > i ? `–${DAY_S[order[j]]}` : ""} ${clock(h.open)}–${clock(h.close)}`);
    i = j + 1;
  }
  return out.join(", ");
}

// WhatsApp bağlantısı yalnızca Türkiye cep numarasından üretilir.
function whatsappHref(phone: string, text: string): string | null {
  let d = phone.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("0")) d = `90${d.slice(1)}`;
  else if (d.length === 10) d = `90${d}`;
  return /^905\d{9}$/.test(d) ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : null;
}

// İşletmenin herkese açık sayfası. Başlıklar, sabit yazılar ve ana sütundaki bölüm sırası tüm firmalar için ortak
// şablondan (site ayarı "profileLayout") gelir; yönetici ?duzenle=1 ile sayfa üzerinde düzenler.
export default async function BusinessPage({ params, searchParams }: { params: Promise<{ sektor: string; tenantId: string }>; searchParams: Promise<{ duzenle?: string }> }) {
  const { sektor, tenantId } = await params;
  if (!isSectorKey(sektor)) notFound();
  const db = getDb();
  const edit = await canEditFront((await searchParams).duzenle);
  const [page, booking, site] = await Promise.all([getPublicBusinessPage(db, tenantId), getBookingPage(db, tenantId), getSiteSettings(db)]);
  if (!page || !booking || page.sector !== sektor) notFound();
  const inquiry = sektor === "dugun-salonu" || sektor === "organizasyon";
  const sectorLabel = SECTORS[sektor].label;
  const place = [page.district, page.city].filter(Boolean).join(", ");
  const mapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${page.address} ${place}`.trim())}`;
  const hours = hoursSummary(booking.dayHours);
  const wa = whatsappHref(page.phone, `Merhaba, ${site.brand.siteName} üzerindeki ${page.name} sayfanızdan yazıyorum.`);
  const PL = site.profileLayout;
  const T = (k: string) => {
    const def = PROFILE_TEXTS[k] ?? "";
    const raw = PL.texts[k] ?? def;
    const node = richParts(raw).map((p, i) => (p.em ? <em key={i}>{p.text}</em> : p.text));
    return edit ? <span data-ek={k} data-raw={raw} data-def={def} data-max={120}>{node}</span> : <>{node}</>;
  };
  const duration = (s: (typeof booking.services)[number]) =>
    sektor === "dugun-salonu" ? `${s.guestCount ?? "–"} kişi` : s.durationType === "tam" ? "Tam gün" : s.durationType === "yarim" ? "Yarım gün" : s.durationMin >= 60 ? `${+(s.durationMin / 60).toFixed(1)} sa` : `${s.durationMin} dk`;
  const price = (n: number) => (!page.showPrices ? "" : n > 0 ? TL(n) : "Fiyat sorunuz");
  const picks: PickService[] = booking.services.map((s) => ({ id: s.id, name: s.name, meta: duration(s), price: price(s.priceTl) }));

  const has: Record<ProfileSectionId, boolean> = {
    about: Boolean(page.description), amenities: page.amenities.length > 0, services: page.showServices && booking.services.length > 0,
    team: booking.staff.length > 0, hours: Boolean(booking.dayHours), gallery: page.gallery.length > 0, reviews: true, location: true,
  };
  const shown = (id: ProfileSectionId) => has[id] && !PL.sections.find((x) => x.id === id)?.hidden;
  const tabs = [
    shown("services") && { href: "#hizmetler", label: `Hizmetler (${booking.services.length})` },
    shown("gallery") && { href: "#galeri", label: `Galeri (${page.gallery.length})` },
    shown("reviews") && { href: "#yorumlar", label: `Yorumlar (${page.rating.count})` },
    { href: "#konum", label: "Konum ve saatler" },
  ].filter(Boolean) as Array<{ href: string; label: string }>;

  const SEC: Record<ProfileSectionId, React.ReactNode> = {
    about: (
      <section className="pp-sec">
        <h2 className="pp-h2">{T("pf.about")}</h2>
        <p className="pp-about">{page.description}</p>
      </section>
    ),
    team: (
      <section className="pp-sec" aria-label="Ekip">
        <h2 className="pp-h2 pp-sr">{T("pf.team")}</h2>
        <ul className="pp-team">
          {booking.staff.map((m) => (
            <li key={m.id}><span aria-hidden="true">{initials(m.name)}</span>{m.name}{m.role && <small> · {m.role}</small>}</li>
          ))}
        </ul>
      </section>
    ),
    services: (
      <section id="hizmetler" className="pp-sec">
        <header className="pp-head"><h2 className="pp-h2">{T("pf.services")}</h2><small>{booking.services.length} hizmet listeleniyor</small></header>
        <ul className="pp-svcs">
          {booking.services.map((s) => (
            <li key={s.id} className="pp-svc">
              <div className="pp-svc__body">
                <strong>{s.name}</strong>
                <span className="pp-svc__meta">
                  <span><svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>{duration(s)}</span>
                  {sektor === "dugun-salonu" && venueMenuLabel(s.menu) && <span>{venueMenuLabel(s.menu)}</span>}
                  {s.tag ? <span className="is-tag">{s.tag}</span> : s.features[0] && <span>{s.features[0]}</span>}
                </span>
                {(s.deliverables.length > 0 || (page.showPrices && s.depositTl > 0)) && (
                  <small className="pp-svc__fine">
                    {s.deliverables.length > 0 && `Teslim: ${s.deliverables.map((d) => (d.qty ? `${d.name} (${d.qty})` : d.name)).join(", ")}`}
                    {s.deliverables.length > 0 && page.showPrices && s.depositTl > 0 && " · "}
                    {page.showPrices && s.depositTl > 0 && `Kapora ${TL(s.depositTl)}`}
                  </small>
                )}
                {page.showPrices && <b className="pp-svc__price">{price(s.priceTl)}{s.priceTl > 0 && s.vatRate > 0 && <small> %{s.vatRate} KDV {s.vatIncluded ? "dahil" : "hariç"}</small>}</b>}
              </div>
              <PickButton id={s.id} name={s.name} verb={inquiry ? "teklif için seç" : "randevu için seç"} />
            </li>
          ))}
        </ul>
      </section>
    ),
    gallery: (
      <section id="galeri" className="pp-sec">
        <header className="pp-head"><h2 className="pp-h2">{T("pf.gallery")}</h2><small className="is-accent">{page.gallery.length} fotoğraf</small></header>
        <div className="pp-gal">
          {page.gallery.map((g, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={g} alt={`${page.name} fotoğraf ${i + 1}`} loading="lazy" />
          ))}
        </div>
      </section>
    ),
    reviews: (
      <section id="yorumlar" className="pp-sec">
        <header className="pp-head"><h2 className="pp-h2">{T("pf.reviews")}</h2>{page.rating.count > 0 && <small><span className="pp-star">★</span> {page.rating.average.toFixed(1)} / 5.0 ({page.rating.count})</small>}</header>
        {page.reviews.length === 0 ? <p className="pp-muted">{T("pf.noReviews")}</p> : (
          <ul className="pp-revs">
            {page.reviews.map((r) => (
              <li key={r.id} className="pp-rev">
                <header><strong>{r.customerName}</strong><time dateTime={r.createdAt}>{MONTH.format(new Date(r.createdAt))}</time></header>
                <span className="pp-star" aria-label={`${r.rating} yıldız`}>{"★".repeat(r.rating)}<i>{"★".repeat(5 - r.rating)}</i></span>
                {r.body && <p>“{r.body}”</p>}
              </li>
            ))}
          </ul>
        )}
        <ReviewForm tenantId={tenantId} />
      </section>
    ),
    amenities: (
      <section className="pp-sec">
        <h2 className="pp-h2">{T("pf.amenities")}</h2>
        <ul className="pp-chips">{page.amenities.map((a) => <li key={a}>{a}</li>)}</ul>
      </section>
    ),
    hours: (
      <section id="saatler" className="pp-sec">
        <header className="pp-head"><h2 className="pp-h2">{T("pf.hours")}</h2>{page.isOpenNow && <small className="is-accent">● Şu an açık</small>}</header>
        <ul className="pp-hours">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const h = booking.dayHours?.[d];
            const today = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Istanbul" })).getDay() === d;
            return <li key={d} className={today ? "is-today" : ""}><span>{DAY[d]}</span><b>{h ? `${clock(h.open)} – ${clock(h.close)}` : "Kapalı"}</b></li>;
          })}
        </ul>
      </section>
    ),
    location: (
      <section id="konum" className="pp-sec">
        <h2 className="pp-h2">{T("pf.location")}</h2>
        <div className="pp-loc">
          <div>
            <strong>{page.address || T("pf.noAddress")}</strong>
            <small>{[place, hours].filter(Boolean).join(" · ")}</small>
          </div>
          <a href={mapsHref} target="_blank" rel="noopener noreferrer" className="pp-pill">{T("pf.directions")} <span aria-hidden="true">↗</span></a>
        </div>
      </section>
    ),
  };

  const ig = page.instagram;

  return (
    <>
      <RandevuHeader />
      <main id="icerik" className="pp" style={LIGHT_PAGE}>
        <div className="container">
          <section className="pp-hero">
            {page.cover ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="pp-hero__img" src={page.cover} alt="" style={fitStyle(page.coverFit)} />
            ) : page.gallery[0] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="pp-hero__img" src={page.gallery[0]} alt="" style={fitStyle(null)} />
            ) : null}
            <nav className="pp-crumbs" aria-label="Konum">
              <Link href="/randevu">{site.brand.siteName}</Link><i aria-hidden="true">›</i>
              <Link href={`/randevu/${sektor}`}>{sectorLabel}</Link><i aria-hidden="true">›</i>
              <Link href={`/randevu/${sektor}?il=${encodeURIComponent(page.city)}`}>{page.city}</Link>
              {page.district && <><i aria-hidden="true">›</i><span aria-current="page">{page.district}</span></>}
            </nav>
            <div className="pp-hero__tools"><ShareButton title={page.name} /></div>
            <div className="pp-hero__id">
              <span className="pp-hero__logo">
                {page.logo
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={page.logo} alt="" style={fitStyle(page.logoFit)} />
                  : <span aria-hidden="true">{initials(page.name)}</span>}
              </span>
              <div className="pp-hero__text">
                <h1>{page.name}</h1>
                <p>
                  <span><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></svg>{page.address ? `${page.address}, ${place}` : `${sectorLabel} · ${place}`}</span>
                  <span className="pp-hero__rate"><span className="pp-star">★</span> {page.rating.count > 0 ? <><b>{page.rating.average.toFixed(1)}</b> ({page.rating.count} değerlendirme)</> : "Henüz değerlendirme yok"}</span>
                </p>
                {edit && <FirmContentEditor tenantId={page.tenantId} name={page.name} initial={{ description: page.description, phone: page.phone, address: page.address, instagram: page.instagram, cover: page.cover, logo: page.logo }} />}
              </div>
            </div>
          </section>

          <div className="pp-grid">
            <div className="pp-main">
              <nav className="pp-tabs" aria-label="Sayfa bölümleri" style={{ order: 0 }}>
                {tabs.map((t, i) => <a key={t.href} href={t.href} className={i === 0 ? "is-on" : ""}>{t.label}</a>)}
              </nav>
              {PL.sections.map(({ id, hidden }, i) => {
                const node = SEC[id];
                if (!edit) return hidden || !has[id] ? null : <Fragment key={id}>{node}</Fragment>;
                // Düzenleme modunda tüm bölümler (bu firmada boş olanlar dahil) gösterilir; sıra CSS order ile anında değişir.
                return (
                  <div key={id} className={`hm-edsec pe-edsec${hidden ? " is-hidden" : ""}`} data-sec={id} style={{ order: i + 1, position: "relative" }}>
                    <div className="hm-edbar" role="toolbar" aria-label={`${PROFILE_LABEL[id]} bölümü`}>
                      <span className="hm-edbar__grip" draggable data-drag={id} title="Sürükleyip bırakın">⠿ {PROFILE_LABEL[id]}</span>
                      <button type="button" data-act="up" title="Yukarı taşı">↑</button>
                      <button type="button" data-act="down" title="Aşağı taşı">↓</button>
                      <button type="button" data-act="toggle">{hidden ? "Göster" : "Gizle"}</button>
                    </div>
                    {has[id] ? node : <p className="hm-edempty">{PROFILE_LABEL[id]}: bu firmada içerik yok; içeriği olan firmalarda bu sırada görünür.</p>}
                  </div>
                );
              })}
            </div>

            <aside className="pp-side">
              <BookingCard
                title={T(inquiry ? "pf.inquiry" : "pf.booking")} sub={T(inquiry ? "pf.inquirySub" : "pf.bookingSub")}
                services={picks} inline={!inquiry}
                cta={inquiry ? "Teklif ve müsaitlik iste" : "Randevu al"} ctaPicked={inquiry ? "Seçili hizmetle teklif iste" : "Seçili hizmetle randevu al"}
                whatsapp={wa} whatsappLabel={T("pf.whatsapp")}>
                {inquiry ? (
                  <InquiryForm headless tenantId={page.tenantId} firmName={page.name} city={page.city} venue={sektor === "dugun-salonu"}
                    services={booking.services.map((x) => ({ id: x.id, name: x.name, priceTl: page.showPrices ? x.priceTl : 0, detail: sektor === "dugun-salonu" ? `${x.guestCount ?? "–"} kişi · ${venueMenuLabel(x.menu) || "Menü belirtilmedi"}` : x.features.slice(0, 2).join(" · ") || duration(x) }))} />
                ) : (
                  <BookingForm compact tenantId={page.tenantId} services={booking.services} staff={booking.staff} />
                )}
              </BookingCard>
              <p className="pp-side__note">
                <b className={page.isOpenNow ? "is-open" : ""}>{page.isOpenNow ? "● Şu an açık" : page.hoursToday ? "Şu an kapalı" : "Bugün kapalı"}</b>
                {page.hoursToday && ` · Bugün ${clock(page.hoursToday.open)}–${clock(page.hoursToday.close)}`}
                {page.phone && <> · <a href={`tel:${page.phone.replace(/\s/g, "")}`}>{page.phone}</a></>}
              </p>
              {ig && (
                <section className="pp-ig" aria-label="Instagram">
                  <header><span>{T("pf.instagram")}</span><a href={`https://www.instagram.com/${ig}/`} target="_blank" rel="noopener noreferrer">@{ig}</a></header>
                  <div className="pp-ig__who">
                    <span className="pp-ig__av">
                      {page.logo
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={page.logo} alt="" />
                        : <span aria-hidden="true">{initials(page.name)}</span>}
                    </span>
                    <span><strong>{page.name}</strong><small>{sectorLabel} · {page.city}</small></span>
                  </div>
                  <a className="pp-btn pp-btn--soft" href={`https://www.instagram.com/${ig}/`} target="_blank" rel="noopener noreferrer">{T("pf.instagramBtn")} <span aria-hidden="true">↗</span></a>
                </section>
              )}
            </aside>
          </div>
        </div>
      </main>
      <SiteFooter />
      {edit && <HomeEditor initial={PL} settingKey="profileLayout" defaults={DEFAULT_PROFILE_LAYOUT} scope="İşletme profil şablonu" />}
    </>
  );
}
