import { permsFor } from "@/lib/staff-perms";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { getModules } from "@/lib/modules";
import { scopeFor } from "@/lib/scope";
import { getDashboard, type DashAppointment, type DashItem, type DashMoney } from "@/lib/dashboard";
import { isSectorKey, SECTORS } from "@/lib/sectors";
import { PanelShell } from "@/components/panel-shell";
import { PanelIcon } from "@/components/panel-icons";

export const dynamic = "force-dynamic";

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);
const METHOD: Record<string, string> = { nakit: "Nakit", kart: "Kart", havale: "Havale" };
const TL_SHORT = (n: number) => (n >= 1000 ? `₺${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 }).format(n / 1000)}B` : `₺${Math.round(n)}`);
const CLOCK = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const DAY_SHORT = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", weekday: "short", timeZone: "Europe/Istanbul" });
const DATE_LONG = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", weekday: "long", timeZone: "Europe/Istanbul" });
const MONTH = new Intl.DateTimeFormat("tr-TR", { month: "short", timeZone: "UTC" });
const dateOnly = (d: string) => DAY_SHORT.format(new Date(`${d}T12:00:00+03:00`));
const STATUS: Record<string, { label: string; tone: "ok" | "muted" | "err" }> = {
  onaylandi: { label: "Onaylandı", tone: "ok" },
  tamamlandi: { label: "Tamamlandı", tone: "muted" },
  gelmedi: { label: "Gelmedi", tone: "err" },
};
const waLink = (phone: string) => {
  const d = phone.replace(/\D/g, "");
  if (d.length < 10) return null;
  return `https://wa.me/${d.startsWith("90") ? d : `90${d.replace(/^0/, "")}`}`;
};

function Kpi({ icon, label, value, note, tone, className, badge }: { icon: string; label: string; value: string; note?: string; tone?: "up" | "down"; className?: string; badge?: { text: string; down?: boolean } }) {
  return (
    <div className={`db-kpi${className ? ` ${className}` : ""}`}>
      {badge && <span className={`db-kpi__badge${badge.down ? " is-down" : ""}`}>{badge.text}</span>}
      <span className="db-kpi__label"><span className="db-ico"><PanelIcon name={icon} size={16} /></span>{label}</span>
      <strong className="db-kpi__value">{value}</strong>
      {note && <span className="db-kpi__note">{tone && <span className={`db-delta db-delta--${tone}`}>{tone === "up" ? "↑" : "↓"}</span>}{note}</span>}
    </div>
  );
}

function CardHead({ title, href, linkLabel }: { title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="db-card__head">
      <h2>{title}</h2>
      {href && <Link href={href} className="db-more">{linkLabel ?? "Tümünü gör"}</Link>}
    </div>
  );
}

function ApptRow({ a, showDay }: { a: DashAppointment; showDay?: boolean }) {
  const st = STATUS[a.status] ?? STATUS.onaylandi;
  const wa = waLink(a.phone);
  const d = new Date(a.startsAt);
  return (
    <li className="db-appt">
      <div className="db-appt__time">
        <strong>{CLOCK.format(d)}</strong>
        {showDay && <span>{DAY_SHORT.format(d)}</span>}
      </div>
      <div className="db-appt__body">
        <strong>{a.customerName}</strong>
        <span>{[a.serviceName, a.staffName].filter(Boolean).join(" · ")}</span>
      </div>
      <span className={`db-chip db-chip--${st.tone}`}>{st.label}</span>
      {wa ? (
        <a className="db-wa" href={wa} target="_blank" rel="noopener noreferrer" aria-label={`${a.customerName} ile WhatsApp'tan yazış`}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z" /></svg>
        </a>
      ) : <span className="db-wa db-wa--off" aria-hidden="true" />}
    </li>
  );
}

function ItemRow({ i, icon = "calendar" }: { i: DashItem; icon?: string }) {
  return (
    <li className="db-item">
      {i.date ? (
        <span className="db-item__date"><strong>{new Date(`${i.date}T12:00:00+03:00`).getDate()}</strong><span>{MONTH.format(new Date(`${i.date}T12:00:00Z`))}</span></span>
      ) : <span className="db-item__date db-item__date--blank" aria-hidden="true"><PanelIcon name={icon} size={18} /></span>}
      <div className="db-appt__body">
        <strong>{i.title}</strong>
        <span>{i.subtitle || (i.date ? dateOnly(i.date) : "")}</span>
      </div>
      {i.badge && <span className="db-chip db-chip--muted">{i.badge}</span>}
    </li>
  );
}

function Empty({ text, hint }: { text: string; hint?: string }) {
  return (
    <div className="db-empty">
      <span className="db-empty__ico" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></svg></span>
      <span>{text}</span>
      {hint && <small className="db-empty__hint">{hint}</small>}
    </div>
  );
}

// Son altı ayın gelir ve gideri: gruplanmış çubuklar, ortak eksen, üzerine gelince değerler.
function MoneyChart({ m }: { m: DashMoney }) {
  const max = Math.max(1, ...m.months.flatMap((x) => [x.income, x.expense]));
  const label = (key: string) => MONTH.format(new Date(`${key}-15T12:00:00Z`));
  return (
    <figure className="db-chart" aria-label="Son altı ayın gelir ve gideri">
      <div className="db-legend">
        <span><i className="db-sw db-sw--in" />Gelir</span>
        <span><i className="db-sw db-sw--out" />Gider</span>
      </div>
      <div className="db-bars">
        {m.months.map((x) => (
          <div key={x.key} className="db-col" tabIndex={0}>
            <div className="db-col__plot">
              <span className="db-bar db-bar--in" style={{ height: `${(x.income / max) * 100}%` }} />
              <span className="db-bar db-bar--out" style={{ height: `${(x.expense / max) * 100}%` }} />
            </div>
            <span className="db-col__label">{label(x.key)}</span>
            <span className="db-tip" role="tooltip">
              <strong>{label(x.key)}</strong>
              <span><i className="db-sw db-sw--in" />Gelir {TL(x.income)}</span>
              <span><i className="db-sw db-sw--out" />Gider {TL(x.expense)}</span>
              <span>Net {TL(x.income - x.expense)}</span>
            </span>
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>Aylık gelir ve gider</caption>
        <thead><tr><th>Ay</th><th>Gelir</th><th>Gider</th></tr></thead>
        <tbody>{m.months.map((x) => <tr key={x.key}><td>{label(x.key)}</td><td>{TL(x.income)}</td><td>{TL(x.expense)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

// İşletme paneli ana sayfası: günün özeti.
export default async function OverviewPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (!role) notFound();
  const tenant = await getTenant(db, tenantId);
  if (!tenant) notFound();
  const modules = await getModules(db, tenantId);
  const scope = await scopeFor(db, tenantId, user.id, role);
  const isOwner = role === "owner";
  const sector = tenant.sector && isSectorKey(tenant.sector) ? tenant.sector : null;
  const d = await getDashboard(db, tenantId, { userId: user.id, tenantName: tenant.name, sector, isOwner, scope, modules });
  // Telefonları gizli personel: WhatsApp bağlantıları gösterilmez (sunucuda boşaltılır, sayfaya gitmez).
  if ((await permsFor(db, tenantId, user.id, role)).hidePhones) {
    for (const a of [...d.todayList, ...d.upcoming]) a.phone = "";
  }
  const base = `/panel/${tenantId}`;
  const now = Date.now();
  // Düğün salonu ve organizasyon seans/etkinlik ile çalışır: karşılama bandı ve göstergeler bunlara göre.
  const eventLed = (sector === "dugun-salonu" || sector === "organizasyon") && d.sector !== null;
  const nextItem = eventLed ? d.sector!.items[0] ?? null : null;
  const nextLabel = sector === "dugun-salonu" ? "Sıradaki düğün" : sector === "organizasyon" ? "Sıradaki etkinlik" : "Sıradaki randevu";
  const primary = eventLed
    ? { href: `${base}/${d.sector!.href}`, label: sector === "dugun-salonu" ? "Seans ekle" : "Yeni etkinlik" }
    : { href: `${base}/randevular`, label: "Yeni randevu" };
  const next = d.todayList.find((a) => new Date(a.startsAt).getTime() >= now) ?? d.upcoming[0] ?? null;
  const m = d.money;
  const change = m && m.prevMonthIncome > 0 ? Math.round(((m.monthIncome - m.prevMonthIncome) / m.prevMonthIncome) * 100) : null;
  const headline = eventLed
    ? d.inquiries && d.inquiries.count > 0 ? `${d.inquiries.count} yeni teklif talebi sizi bekliyor.` : d.sector!.count > 0 ? `${d.sector!.count} ${d.sector!.countLabel} planlı.` : "Takviminiz şimdilik boş."
    : d.todayCount > 0
    ? `Bugün ${d.todayCount} randevunuz var.`
    : d.sector && d.sector.count > 0 ? `${d.sector.count} ${d.sector.countLabel} sizi bekliyor.` : "Bugün sakin bir gün.";

  return (
    <PanelShell
      tenantId={tenantId}
      tenantName={tenant.name}
      sectorLabel={sector ? SECTORS[sector].label : null}
      current="ozet"
      publicHref={sector ? `/randevu/${sector}/${tenantId}` : null}
      role={role}
      modules={modules}
      title="Genel bakış"
    >
      <div className="db">
        <section className="db-hero">
          <div className="db-hero__main">
            <p className="db-hero__hello">{d.greeting}, {d.name}</p>
            <p className="db-hero__title">{headline}</p>
            <p className="db-hero__date">{DATE_LONG.format(new Date())}</p>
            {/* Mobil: sıradaki iş ve sayılar tek şeritte (Stitch "Mobil Genel Bakış"). */}
            <p className="db-hero__pill">
              <PanelIcon name="calendar" size={16} />
              <span>{eventLed
                ? (nextItem ? `${nextItem.date ? `${dateOnly(nextItem.date)} · ` : ""}${nextItem.title}` : "Planlı kayıt yok")
                : next ? `${CLOCK.format(new Date(next.startsAt))} · ${next.customerName}` : "Sırada randevu yok"}</span>
              {!eventLed && <><i aria-hidden="true">•</i><span>{d.todayCount} bugün</span><i aria-hidden="true">•</i><span>{d.weekCount} bu hafta</span></>}
              {d.inquiries ? <><i aria-hidden="true">•</i><b>{d.inquiries.count} yeni talep</b></> : isOwner && d.pendingReviews > 0 ? <><i aria-hidden="true">•</i><b>{d.pendingReviews} bekleyen onay</b></> : null}
            </p>
            <div className="db-hero__actions">
              <Link href={primary.href} className="db-btn db-btn--light">{primary.label}</Link>
              {eventLed && d.inquiries && <Link href={`${base}/teklifler`} className="db-btn db-btn--ghost">Teklif talepleri</Link>}
              {!eventLed && d.sector && <Link href={`${base}/${d.sector.href}`} className="db-btn db-btn--ghost">{d.sector.title}</Link>}
              {isOwner && modules.ledger !== false && <Link href={`${base}/kasa`} className="db-btn db-btn--ghost">Gelir / Gider</Link>}
            </div>
          </div>
          <aside className="db-hero__side">
            <span className="db-hero__label">{nextLabel}</span>
            {eventLed ? (
              nextItem ? (
                <div className="db-next">
                  <strong>{nextItem.date ? `${dateOnly(nextItem.date)} · ` : ""}{nextItem.title}</strong>
                  <span>{nextItem.subtitle}</span>
                </div>
              ) : <strong className="db-next">Planlı kayıt yok</strong>
            ) : next ? (
              <div className="db-next">
                <strong>{CLOCK.format(new Date(next.startsAt))} · {next.customerName}</strong>
                <span>{[next.serviceName, next.staffName].filter(Boolean).join(" · ")}{d.todayList.includes(next) ? "" : ` · ${DAY_SHORT.format(new Date(next.startsAt))}`}</span>
              </div>
            ) : <strong className="db-next">Sırada randevu yok</strong>}
            <div className="db-hero__stats">
              {eventLed ? (
                <div><strong>{d.sector!.count}</strong><span>{d.sector!.countLabel}</span></div>
              ) : (
                <>
                  <div><strong>{d.todayCount}</strong><span>bugün</span></div>
                  <div><strong>{d.weekCount}</strong><span>7 gün içinde</span></div>
                </>
              )}
              {d.inquiries ? <div><strong>{d.inquiries.count}</strong><span>yeni talep</span></div>
                : isOwner ? <div><strong>{d.pendingReviews}</strong><span>onay bekleyen yorum</span></div> : null}
            </div>
          </aside>
        </section>

        <section className="db-kpis" aria-label="Özet göstergeler">
          {eventLed ? (
            <>
              <Kpi icon="calendar" label={d.sector!.title} value={String(d.sector!.count)} note={d.sector!.countLabel} />
              {d.inquiries && <Kpi icon="users" label="Yeni teklif talebi" value={String(d.inquiries.count)} note="yanıt bekliyor" />}
            </>
          ) : (
            <>
              <Kpi icon="calendar" label="Bugün randevu" value={String(d.todayCount)} note={d.todayCount ? "planlandı" : "Planlanmış randevu yok"} />
              <Kpi icon="users" label="Bu hafta randevu" value={String(d.weekCount)} note="önümüzdeki 7 gün" />
            </>
          )}
          {m ? (
            <>
              <Kpi icon="wallet" label="Bugün gelir" value={TL(m.todayIncome)} note={m.todayIncome > 0 ? "Tahsil edildi" : "Henüz tahsilat yok"} />
              <Kpi className="db-kpi--wide-only" icon="chart" label="Bu ay gelir" value={TL(m.monthIncome)} note={change === null ? "geçen ay kayıt yok" : `%${Math.abs(change)} geçen aya göre`} tone={change === null ? undefined : change >= 0 ? "up" : "down"} />
              <Kpi icon="chart" label="Bu ay net" value={TL(m.monthIncome - m.monthExpense)} note={`${TL(m.monthExpense)} gider`}
                badge={change === null ? undefined : { text: `Gelir ${change >= 0 ? "+" : "−"}%${Math.abs(change)}`, down: change < 0 }} />
            </>
          ) : d.sector && !eventLed ? (
            <Kpi icon="store" label={d.sector.title} value={String(d.sector.count)} note={d.sector.countLabel} />
          ) : null}
        </section>

        <div className="db-grid">
          <section className="db-card">
            <CardHead title="Bugünkü randevular" href={`${base}/randevular`} linkLabel="Takvime git" />
            {d.todayList.length ? <ul className="db-list">{d.todayList.slice(0, 6).map((a) => <ApptRow key={a.id} a={a} />)}</ul> : <Empty text="Bugün için randevu yok." hint="Ajandanız bugün sakin." />}
            {d.todayList.length > 6 && <Link href={`${base}/randevular`} className="db-more db-more--foot">+{d.todayList.length - 6} randevu daha</Link>}
          </section>

          <section className="db-card">
            <CardHead title="Yaklaşan randevular" href={`${base}/randevular`} />
            {d.upcoming.length ? <ul className="db-list">{d.upcoming.map((a) => <ApptRow key={a.id} a={a} showDay />)}</ul> : <Empty text="Önümüzdeki 7 günde randevu yok." hint="Rezervasyon bağlantınızı müşterilerle paylaşabilirsiniz." />}
          </section>

          {m && (
            <section className="db-card db-card--wide">
              <CardHead title="Gelir ve gider" href={`${base}/kasa`} linkLabel="Kasaya git" />
              <div className="db-money">
                {/* Mobil: tek satır nakit akışı çubuğu (grafik yerine). */}
                {(() => {
                  const sum = m.monthIncome + m.monthExpense;
                  const inPct = sum > 0 ? Math.round((m.monthIncome / sum) * 100) : 0;
                  return (
                    <div className="db-flow">
                      <div className="db-flow__head"><span>Aylık nakit akışı</span><strong>{TL(m.monthIncome)} / {TL(m.monthExpense)}</strong></div>
                      <span className="db-flow__bar" role="img" aria-label={sum > 0 ? `Gelir %${inPct}, gider %${100 - inPct}` : "Bu ay hareket yok"}>
                        {sum > 0 && <><i className="is-in" style={{ flexGrow: m.monthIncome }} /><i className="is-out" style={{ flexGrow: m.monthExpense }} /></>}
                      </span>
                      <div className="db-flow__legend">
                        <span>%{sum > 0 ? inPct : 0} Tahsilat</span>
                        <b className={m.monthIncome - m.monthExpense < 0 ? "is-due" : ""}>Net kâr: {TL(m.monthIncome - m.monthExpense)}{m.monthIncome > 0 ? ` (%${Math.round(((m.monthIncome - m.monthExpense) / m.monthIncome) * 100)})` : ""}</b>
                        <span>%{sum > 0 ? 100 - inPct : 0} Harcama</span>
                      </div>
                    </div>
                  );
                })()}
                {m.months.some((x) => x.income > 0 || x.expense > 0) ? <MoneyChart m={m} /> : <Empty text="Son altı ayda kasa kaydı yok. Gelir ve giderleri kasaya ekledikçe grafik burada oluşur." />}
                <div className="db-recent">
                  <h3>Son hareketler</h3>
                  {m.recent.length ? (
                    <ul className="db-list">
                      {m.recent.map((r) => (
                        <li key={r.id} className="db-tx">
                          <span className={`db-tx__dot db-tx__dot--${r.kind === "gelir" ? "in" : "out"}`} aria-hidden="true"><PanelIcon name={r.kind === "gelir" ? "in" : "out"} size={16} /></span>
                          <div className="db-appt__body"><strong>{r.description || r.category}</strong><span>{DAY_SHORT.format(new Date(r.occurredAt))}{METHOD[r.method] ? ` • ${METHOD[r.method]}` : ""}{r.description ? ` • ${r.category}` : ""}</span></div>
                          <strong className={`db-tx__amt is-${r.kind === "gelir" ? "in" : "out"}`}>{r.kind === "gelir" ? "+" : "−"}{TL(r.amount)}<span className="sr-only">{r.kind}</span></strong>
                        </li>
                      ))}
                    </ul>
                  ) : <Empty text="Henüz kasa hareketi yok." />}
                  <p className="db-mini">Bu ay: <strong>{TL_SHORT(m.monthIncome)}</strong> gelir, <strong>{TL_SHORT(m.monthExpense)}</strong> gider</p>
                  <Link href={`${base}/kasa?donem=ay`} className="db-allfin">Tüm finans hareketlerini listele</Link>
                </div>
              </div>
            </section>
          )}
          {m && change !== null && (
            <p className="db-insight"><PanelIcon name="chart" size={16} />Bu ayın geliri geçen aya göre <b className={change < 0 ? "is-down" : ""}>%{Math.abs(change)} {change >= 0 ? "artış" : "düşüş"}</b> gösteriyor.</p>
          )}

          {d.sector && (
            <section className="db-card" style={eventLed ? { order: -1 } : undefined}>
              <CardHead title={d.sector.title} href={`${base}/${d.sector.href}`} />
              {d.sector.items.length ? <ul className="db-list">{d.sector.items.map((i) => <ItemRow key={i.id} i={i} icon={sector === "fotografci" ? "camera" : "calendar"} />)}</ul> : <Empty text={d.sector.empty} />}
            </section>
          )}

          {d.inquiries && (
            <section className="db-card" style={eventLed ? { order: -1 } : undefined}>
              <CardHead title="Bekleyen teklif talepleri" href={`${base}/teklifler`} />
              {d.inquiries.items.length ? <ul className="db-list">{d.inquiries.items.map((i) => <ItemRow key={i.id} i={{ ...i, badge: "Yeni" }} icon="users" />)}</ul> : <Empty text="Bekleyen talep yok." />}
            </section>
          )}

          {isOwner && !d.inquiries && (
            <section className="db-card">
              <CardHead title="Bekleyenler" />
              {d.pendingReviews > 0 ? (
                <ul className="db-list">
                  <li className="db-item">
                    <span className="db-item__date db-item__date--blank" aria-hidden="true"><PanelIcon name="store" size={18} /></span>
                    <div className="db-appt__body"><strong>{d.pendingReviews} yorum onay bekliyor</strong><span>Yayınlanmadan müşteri sayfasında görünmez</span></div>
                    <Link href={`${base}/isletme-profili#yorumlar`} className="db-more">İncele</Link>
                  </li>
                </ul>
              ) : <Empty text="Onay bekleyen bir şey yok." />}
            </section>
          )}
        </div>
      </div>
    </PanelShell>
  );
}
