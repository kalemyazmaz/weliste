import { notFound } from "next/navigation";
import { RandevuHeader } from "@/components/randevu-shell";
import { getDb } from "@/lib/db";
import { getBookingPage } from "@/lib/booking-public";
import { getPublicBusinessPage } from "@/lib/business-profile";
import { isSectorKey, SECTORS } from "@/lib/sectors";
import { BookingForm } from "./BookingForm";
import { ReviewForm } from "./ReviewForm";
import { LIGHT_PAGE } from "@/components/light-page";
import { InquiryForm } from "./InquiryForm";
import { fitStyle } from "@/lib/image-fit";
import { venueMenuLabel } from "@/lib/venue-catalog";
import { Fragment } from "react";
import { getSiteSettings } from "@/lib/site";
import { DEFAULT_PROFILE_LAYOUT, PROFILE_LABEL, PROFILE_TEXTS, richParts, type ProfileSectionId } from "@/lib/home-layout";
import { HomeEditor } from "../../_home/HomeEditor";
import { canEditFront } from "../../_home/can-edit";
import { FirmContentEditor } from "../../_home/FirmContentEditor";

export const dynamic = "force-dynamic";

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);
const minToClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const stars = (n: number) => "★".repeat(Math.round(n)) + "☆".repeat(5 - Math.round(n));
const sectionTitle = { margin: 0, fontSize: "1.05rem" } as const;
const card = { display: "grid", gap: 8, padding: 14, borderRadius: 14, border: "1px solid var(--line)", background: "var(--surface)" } as const;

// İşletmenin herkese açık sayfası: profil, hizmetler, galeri, konum, randevu kartı ve en altta yorumlar.
// Başlıklar, sabit yazılar ve bölüm sırası tüm firmalar için ortak şablondan (site ayarı "profileLayout") gelir;
// yönetici ?duzenle=1 ile sayfa üzerinde düzenler.
export default async function BusinessPage({ params, searchParams }: { params: Promise<{ sektor: string; tenantId: string }>; searchParams: Promise<{ duzenle?: string }> }) {
  const { sektor, tenantId } = await params;
  if (!isSectorKey(sektor)) notFound();
  const db = getDb();
  const edit = await canEditFront((await searchParams).duzenle);
  const [page, booking, site] = await Promise.all([getPublicBusinessPage(db, tenantId), getBookingPage(db, tenantId), getSiteSettings(db)]);
  if (!page || !booking || page.sector !== sektor) notFound();
  const inquirySector = sektor === "dugun-salonu" || sektor === "organizasyon";
  const mapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${page.address} ${page.city}`.trim())}`;
  const total = page.ratingBreakdown.reduce((a, b) => a + b, 0);
  const labels = ["5", "4", "3", "2", "1"];
  const PL = site.profileLayout;
  const T = (k: string) => {
    const def = PROFILE_TEXTS[k] ?? "";
    const raw = PL.texts[k] ?? def;
    const node = richParts(raw).map((p, i) => (p.em ? <em key={i}>{p.text}</em> : p.text));
    return edit ? <span data-ek={k} data-raw={raw} data-def={def} data-max={120}>{node}</span> : <>{node}</>;
  };
  // Bölüm numaraları, şablon sırasında görünen numaralı bölümlere göre verilir.
  const has: Record<ProfileSectionId, boolean> = {
    about: Boolean(page.description), amenities: page.amenities.length > 0, services: page.showServices && booking.services.length > 0,
    team: booking.staff.length > 0, hours: Boolean(booking.dayHours), gallery: page.gallery.length > 0, location: true,
  };
  const numbered = PL.sections.filter((x) => !x.hidden && has[x.id] && ["services", "team", "hours", "location"].includes(x.id)).map((x) => x.id as string);
  const num = (k: string) => String(numbered.indexOf(k) + 1).padStart(2, "0");

  const SEC: Record<ProfileSectionId, React.ReactNode> = {
    about: (
<section style={{ display: "grid", gap: 8 }}>
                  <h2 style={sectionTitle}>{T("pf.about")}</h2>
                  <p style={{ margin: 0, lineHeight: 1.6, whiteSpace: "pre-line" }}>{page.description}</p>
                </section>
    ),
    amenities: (
<section style={{ display: "grid", gap: 10 }}>
                  <h2 style={sectionTitle}>{T("pf.amenities")}</h2>
                  <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {page.amenities.map((a) => (
                      <li key={a} style={{ padding: "6px 12px", borderRadius: 999, border: "1px solid var(--line)", background: "var(--surface)", fontSize: ".9rem", fontWeight: 600 }}>{a}</li>
                    ))}
                  </ul>
                </section>
    ),
    services: (
<section id="hizmetler" className="fd-sec" style={{ scrollMarginTop: 96 }}>
                  <header className="fd-sec__head"><span>{num("services")}</span><h2>{T("pf.services")}</h2><small>{booking.services.length} aktif hizmet</small></header>
                  <ul className="fd-svcs">
                    {booking.services.map((s) => (
                      <li key={s.id} className="fd-svc">
                        <div className="fd-svc__text">
                          <strong>{s.name}{s.tag && <em>{s.tag}</em>}</strong>
                          {s.features.length > 0 && <p>{s.features.slice(0, 3).join(" · ")}{s.features.length > 3 ? " …" : ""}</p>}
                          {s.deliverables.length > 0 && <p className="fd-svc__deliv">Teslim: {s.deliverables.map((d) => (d.qty ? `${d.name} (${d.qty})` : d.name)).join(" · ")}</p>}
                          <small>{sektor === "dugun-salonu" ? `${s.guestCount ?? "–"} kişi · ${venueMenuLabel(s.menu) || "Menü belirtilmedi"}` : s.durationType === "tam" ? "Tam gün" : s.durationType === "yarim" ? "Yarım gün" : s.durationMin >= 60 ? `${+(s.durationMin / 60).toFixed(1)} saat` : `${s.durationMin} dk`}
                            {page.showPrices && s.priceTl > 0 && s.vatRate > 0 && ` · %${s.vatRate} KDV ${s.vatIncluded ? "dahil" : "hariç"}`}
                            {page.showPrices && s.depositTl > 0 && ` · Kapora ${TL(s.depositTl)}`}</small>
                        </div>
                        {page.showPrices && <span className="fd-svc__price">{s.priceTl > 0 ? TL(s.priceTl) : "Sorunuz"}</span>}
                        <a className="fd-svc__add" href={inquirySector ? "#teklif" : "#randevu"} aria-label={`${s.name} için ${inquirySector ? "teklif iste" : "randevu al"}`}>+</a>
                      </li>
                    ))}
                  </ul>
                </section>
    ),
    team: (
<section className="fd-sec">
                  <header className="fd-sec__head"><span>{num("team")}</span><h2>{T("pf.team")}</h2></header>
                  <ul className="fd-team">
                    {booking.staff.map((m) => (
                      <li key={m.id}>
                        <span className="fd-team__av" aria-hidden="true">{m.name.trim().charAt(0).toLocaleUpperCase("tr-TR")}</span>
                        <span><strong>{m.name}</strong>{m.role && <small>{m.role}</small>}{!inquirySector && <a href="#randevu">{m.name.split(" ")[0]} ile randevu oluştur →</a>}</span>
                      </li>
                    ))}
                  </ul>
                </section>
    ),
    hours: (
<section className="fd-sec">
                  <header className="fd-sec__head"><span>{num("hours")}</span><h2>{T("pf.hours")}</h2>{page.isOpenNow && <small className="fd-open">● Şu an açık</small>}</header>
                  <ul className="fd-hours">
                    {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                      const h = booking.dayHours?.[d];
                      return <li key={d} className={new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Istanbul" })).getDay() === d ? "is-today" : ""}><span>{["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"][d]}</span><b>{h ? `${minToClock(h.open)} – ${minToClock(h.close)}` : "Kapalı"}</b></li>;
                    })}
                  </ul>
                </section>
    ),
    gallery: (
<section style={{ display: "grid", gap: 10 }}>
                  <h2 style={sectionTitle}>{T("pf.gallery")}</h2>
                  <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fill, minmax(104px, 1fr))" }}>
                    {page.gallery.map((g, i) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={i} src={g} alt={`${page.name} fotoğraf ${i + 1}`} style={{ width: "100%", aspectRatio: "1 / 1", objectFit: "cover", borderRadius: 10 }} />
                    ))}
                  </div>
                </section>
    ),
    location: (
<section className="fd-sec">
                <header className="fd-sec__head"><span>{num("location")}</span><h2>{T("pf.location")}</h2></header>
                <div style={{ ...card, gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "center" }}>
                  <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
                    <strong>{page.city}</strong>
                    <span style={{ color: "var(--muted)", overflowWrap: "anywhere" }}>{page.address || T("pf.noAddress")}</span>
                  </div>
                  <a href={mapsHref} target="_blank" rel="noopener noreferrer" style={{ padding: "10px 14px", borderRadius: 12, background: "var(--plum-700)", color: "#fff", fontWeight: 700, whiteSpace: "nowrap", textDecoration: "none" }}>{T("pf.directions")}</a>
                </div>
              </section>
    ),
  };

  return (
    <>
      <RandevuHeader />
      <main id="icerik" style={LIGHT_PAGE}>
        <section style={{ position: "relative", height: "clamp(160px, 28vw, 300px)", background: "var(--plum-700)" }}>
          <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
            {page.cover && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={page.cover} alt="" style={fitStyle(page.coverFit)} />
            )}
          </div>
          <div className="container" style={{ position: "absolute", left: 0, right: 0, bottom: -44, display: "flex", alignItems: "flex-end", gap: 16 }}>
            {page.logo ? (
              <div style={{ width: 96, height: 96, borderRadius: 20, overflow: "hidden", border: "4px solid var(--bg)", background: "var(--surface)" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={page.logo} alt="" style={fitStyle(page.logoFit)} />
              </div>
            ) : (
              <div aria-hidden="true" style={{ width: 96, height: 96, borderRadius: 20, border: "4px solid var(--bg)", display: "grid", placeItems: "center", fontWeight: 800, fontSize: 32, color: "#fff", background: "var(--plum-700)" }}>{page.name[0]}</div>
            )}
          </div>
        </section>

        <div className="container" style={{ paddingTop: 64, display: "grid", gap: 28 }}>
          <div className="bp-grid" style={{ display: "grid", gap: 28, alignItems: "start" }}>
            <div style={{ display: "grid", gap: edit ? 34 : 26, minWidth: 0 }}>
              <header style={{ display: "grid", gap: 6, order: 0 }}>
                <h1 style={{ margin: 0, fontSize: "clamp(1.6rem, 3vw, 2.2rem)" }}>{page.name}</h1>
                <span style={{ color: "var(--muted)" }}>{SECTORS[sektor].label} · {page.city}</span>
                <span style={{ color: "var(--muted)", fontSize: ".92rem" }}>
                  <span style={{ color: "var(--warn)" }}>{stars(page.rating.average)}</span> {page.rating.count > 0 ? `${page.rating.average.toFixed(1)} · ${page.rating.count} değerlendirme` : "Henüz değerlendirme yok"}
                </span>
                {edit && <FirmContentEditor tenantId={page.tenantId} name={page.name} initial={{ description: page.description, phone: page.phone ?? "", address: page.address ?? "", cover: page.cover, logo: page.logo }} />}
              </header>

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

            <aside className="bp-side" id={inquirySector ? "teklif" : "randevu"} style={{ display: "grid", gap: 14, scrollMarginTop: 96 }}>
              {!inquirySector && <div style={card}>
                <strong>{page.isOpenNow ? "Şu an açık" : page.hoursToday ? "Şu an kapalı" : "Bugün kapalı"}</strong>
                <span style={{ color: "var(--muted)", fontSize: ".92rem" }}>
                  {page.hoursToday ? `Bugün ${minToClock(page.hoursToday.open)} – ${minToClock(page.hoursToday.close)}` : "Bugün randevu alınamıyor"}
                </span>
                {page.phone && <a href={`tel:${page.phone.replace(/\s/g, "")}`} style={{ color: "var(--text)", fontWeight: 700 }}>📞 {page.phone}</a>}
              </div>}
              {inquirySector ? (
                <InquiryForm tenantId={page.tenantId} firmName={page.name} city={page.city} venue={sektor === "dugun-salonu"}
                  services={booking.services.map((x) => ({ id: x.id, name: x.name, priceTl: page.showPrices ? x.priceTl : 0, detail: sektor === "dugun-salonu" ? `${x.guestCount ?? "–"} kişi · ${venueMenuLabel(x.menu) || "Menü belirtilmedi"}` : x.features.slice(0, 2).join(" · ") || (x.durationMin >= 60 ? `${+(x.durationMin / 60).toFixed(1)} saat` : `${x.durationMin} dk`) }))} />
              ) : (
                <div style={{ display: "grid", gap: 8 }}>
                  <h2 style={sectionTitle}>{T("pf.booking")}</h2>
                  <BookingForm tenantId={page.tenantId} services={booking.services} staff={booking.staff} />
                </div>
              )}
            </aside>
          </div>

          <section style={{ display: "grid", gap: 16, paddingBottom: 48 }}>
            <h2 style={{ margin: 0, fontSize: "1.25rem" }}>{T("pf.reviews")}</h2>
            <div className="rv-grid" style={{ display: "grid", gap: 20, alignItems: "start" }}>
              <div style={{ ...card, gap: 12 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                  <span style={{ fontSize: "2.4rem", fontWeight: 800, lineHeight: 1 }}>{page.rating.count > 0 ? page.rating.average.toFixed(1) : "–"}</span>
                  <span style={{ color: "var(--warn)", fontSize: "1.2rem" }}>{stars(page.rating.average)}</span>
                </div>
                <span style={{ color: "var(--muted)", fontSize: ".92rem" }}>{page.rating.count} değerlendirme</span>
                <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
                  {page.ratingBreakdown.map((n, i) => (
                    <li key={labels[i]} style={{ display: "grid", gridTemplateColumns: "14px 1fr 34px", gap: 8, alignItems: "center", fontSize: ".88rem" }}>
                      <span>{labels[i]}</span>
                      <span aria-hidden="true" style={{ height: 8, borderRadius: 999, background: "var(--line)", overflow: "hidden" }}>
                        <span style={{ display: "block", height: "100%", width: total ? `${(n / total) * 100}%` : "0%", background: "var(--warn)" }} />
                      </span>
                      <span style={{ color: "var(--muted)", textAlign: "right" }}>{n}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div style={{ display: "grid", gap: 14 }}>
                {page.reviews.length === 0 ? (
                  <p style={{ margin: 0, color: "var(--muted)" }}>{T("pf.noReviews")}</p>
                ) : (
                  <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 10 }}>
                    {page.reviews.map((r) => (
                      <li key={r.id} style={{ display: "grid", gap: 4, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                          <strong>{r.customerName}</strong>
                          <span style={{ color: "var(--warn)" }}>{stars(r.rating)}</span>
                        </div>
                        {r.body && <p style={{ margin: 0 }}>{r.body}</p>}
                      </li>
                    ))}
                  </ul>
                )}
                <ReviewForm tenantId={tenantId} />
              </div>
            </div>
          </section>
        </div>
      </main>
      {edit && <HomeEditor initial={PL} settingKey="profileLayout" defaults={DEFAULT_PROFILE_LAYOUT} scope="İşletme profil şablonu" />}
      <style>{`
        @media (min-width: 980px) { .bp-grid { grid-template-columns: minmax(0, 1fr) 360px !important; } .bp-side { position: sticky; top: 90px; } }
        @media (min-width: 760px) { .rv-grid { grid-template-columns: 300px minmax(0, 1fr) !important; } }
      `}</style>
    </>
  );
}
