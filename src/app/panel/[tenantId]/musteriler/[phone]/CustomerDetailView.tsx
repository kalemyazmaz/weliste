"use client";

import Link from "next/link";
import { eventTypeLabel, stageLabel } from "@/lib/venue-quote";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CustomerAccount, type AccountMode, type CatalogItem } from "../CustomerAccount";
import { CustomerContracts } from "../CustomerContracts";
import { CustomerEditSheet } from "./CustomerEditSheet";
import { CustomerNote } from "../CustomerNote";
import { DATE_FMT, DATE_TIME_FMT, STATUS, phoneLabel } from "../format";
import { maskPhone } from "@/lib/phone-mask";
import type { InstallmentPlan as Plan } from "@/lib/installments";
import { InstallmentPlan } from "./InstallmentPlan";
import { StaffAvatar } from "@/components/staff-avatar";

interface Detail { phone: string; name: string; email: string; birthDate: string | null; gender: string; photo: string | null; createdAt: string | null; note: string; eventDate: string | null; venue: string; tags: string[]; tcMasked?: string; address?: string; history: Array<{ id: string; serviceName: string; startsAt: string; status: string; staffId: string | null }> }
interface Account { balanceTl: number; open: Array<{ kind: string; id: string; title: string; date: string; totalTl: number; paidTl: number; balanceTl: number }>; sales: Array<{ id: string; date: string; totalTl: number }>; payments: Array<{ kind: string; title: string; amountTl: number; method: string; at: string }> }
interface Contract { id: string; title: string; status: "taslak" | "imzalandi" | "iptal" | "imza_bekliyor" | "kismen_imzalandi" | "tamamlandi"; createdAt: string; updatedAt: string }
type Tab = "genel" | "randevu" | "finans" | "sozlesme";

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);
const Svg = ({ d, size = 16 }: { d: string; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const I = {
  back: "M19 12H5M12 19l-7-7 7-7", msg: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z", edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  plus: "M12 5v14M5 12h14", cal: "M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  phone: "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z",
  mail: "M4 4h16v16H4zM4 6l8 7 8-7", cake: "M4 21h16M5 21v-7h14v7M12 14V9M12 6V5", wallet: "M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8H5a2 2 0 0 1-2-2zM16 14h2",
  pin: "M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  bank: "M3 21h18M5 21V10M19 21V10M12 3 3 8h18zM9 21v-6M15 21v-6",
  pkg: "M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8", check: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12l3 3 5-6", box: "M4 7h16v13H4zM2 4h20v3H2zM10 11h4",
  doc: "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5", note: "M4 4h16v12H8l-4 4zM8 9h8M8 12h5", clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
};
const initials = (n: string) => { const w = n.trim().split(/\s+/).filter(Boolean); return w.length >= 2 ? `${w[0][0]} & ${w[w.length - 1][0]}`.toLocaleUpperCase("tr-TR").replace(" & ", "") : (w[0]?.[0] ?? "M").toLocaleUpperCase("tr-TR"); };

export function CustomerDetailView({ tenantId, detail: d, account, contracts, lifetime, isOwner, notes, staffNames, services, products, maskPhones, plan, canPlan, pkg, team, payAccount, venue }: {
  tenantId: string; detail: Detail; account: Account; contracts: Contract[]; lifetime: number | null; isOwner: boolean; notes: boolean;
  staffNames: Record<string, string>; services: CatalogItem[]; products: CatalogItem[] | null;
  maskPhones: boolean; plan: Plan | null; canPlan: boolean;
  pkg: { name: string; upcoming: boolean; priceTl: number | null; features: string[]; deliverables: Array<{ name: string; qty: string }> } | null;
  team: Array<{ name: string; role: string; color: string; photo: string | null; online: boolean }>;
  venue?: Array<{ id: string; date: string; slot: string; hallName: string; stage: string; status: string; contractNo: string | null; packageName: string; eventType: string; guestCount: number | null; priceTl: number; paidTl: number; balanceTl: number }> | null;
  payAccount: { iban: string; holder: string; bank: string } | null;
}) {
  const [copied, setCopied] = useState(false);
  const copyIban = async () => { if (!payAccount) return; try { await navigator.clipboard.writeText(payAccount.iban); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); } };
  const phoneText = maskPhones ? maskPhone(d.phone) : phoneLabel(d.phone);
  const mapHref = d.venue ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.venue)}` : null;
  const todayIst = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const eventIn = d.eventDate ? Math.round((new Date(`${d.eventDate}T12:00:00+03:00`).getTime() - new Date(`${todayIst}T12:00:00+03:00`).getTime()) / 86400000) : null;
  const eventLabel = eventIn === null ? null : eventIn > 0 ? `Kalan: ${eventIn} gün` : eventIn === 0 ? "Bugün" : `${-eventIn} gün önce`;
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("genel");
  const [mode, setMode] = useState<AccountMode>("ozet");
  const [balance, setBalance] = useState(account.balanceTl);
  const [editing, setEditing] = useState(false);
  const now = Date.now();
  const upcoming = d.history.filter((h) => h.status === "onaylandi" && new Date(h.startsAt).getTime() > now).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const next = upcoming[0];
  const signed = contracts.find((c) => c.status === "imzalandi" || c.status === "tamamlandi");
  const billed = account.open.reduce((a, o) => a + o.totalTl, 0);
  const paid = account.open.reduce((a, o) => a + o.paidTl, 0);
  const pct = billed > 0 ? Math.round((paid / billed) * 100) : 0;
  const newAppt = `/panel/${tenantId}/randevular?tel=${d.phone}&ad=${encodeURIComponent(d.name)}`;
  const goFinance = (m: AccountMode) => { setTab("finans"); setMode(m); };
  // Yaklaşan randevular önce (yakından uzağa), sonra geçmiş (yeniden eskiye).
  const ordered = [...upcoming, ...d.history.filter((h) => !upcoming.includes(h))];

  // Aktivite: randevular, ödemeler ve sözleşmeler tarih sırasıyla.
  const activity = [
    ...d.history.slice(0, 10).map((h) => ({ at: h.startsAt, title: `${h.serviceName} randevusu`, sub: (STATUS[h.status] ?? STATUS.onaylandi).label, tone: h.status === "tamamlandi" ? "ok" : h.status === "iptal" || h.status === "gelmedi" ? "muted" : "teal" })),
    ...account.payments.slice(0, 10).map((p) => ({ at: p.at, title: `${TL(p.amountTl)} ödeme alındı`, sub: `${p.title} · ${({ nakit: "Nakit", kart: "Kart", havale: "Havale" } as Record<string, string>)[p.method] ?? p.method}`, tone: "ok" })),
    ...contracts.slice(0, 5).map((c) => ({ at: c.updatedAt, title: c.status === "imzalandi" ? "Sözleşme imzalandı" : c.status === "iptal" ? "Sözleşme iptal edildi" : "Sözleşme hazırlandı", sub: c.title, tone: c.status === "imzalandi" ? "ok" : "muted" })),
    ...(d.createdAt ? [{ at: new Date(d.createdAt).toISOString(), title: "Müşteri kaydı oluşturuldu", sub: "", tone: "muted" }] : []),
  ].filter((x) => !Number.isNaN(new Date(x.at).getTime())).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);

  return (
    <div className="cd">
      <div className="cd-bar">
        <Link className="ap-sync" href={`/panel/${tenantId}/musteriler`}><Svg d={I.back} /><span>Müşteri listesine dön</span></Link>
        <div className="ap-head__actions">
          {!maskPhones && <a className="ap-sync" href={`https://wa.me/${d.phone}`} target="_blank" rel="noopener noreferrer"><Svg d={I.msg} /><span>WhatsApp</span></a>}
          {d.email && <a className="ap-sync" href={`mailto:${d.email}`}><Svg d={I.mail} /><span>E-posta gönder</span></a>}
          <button type="button" className="ap-sync" onClick={() => setEditing(true)}><Svg d={I.edit} /><span>Düzenle</span></button>
          <Link className="btn btn--primary ap-new cr-new" href={newAppt}><Svg d={I.plus} />Yeni randevu</Link>
        </div>
      </div>

      <section className="cd-hero">
        <div className="cd-hero__who">
          {d.photo ? <img src={d.photo} alt="" className="cd-av cd-av--img" /> /* eslint-disable-line @next/next/no-img-element */ : <span className="cd-av" aria-hidden="true">{initials(d.name || "M")}</span>}
          <div className="cd-hero__text">
            <h1>{d.name || "İsimsiz müşteri"}</h1>
            <div className="cd-chips">
              {signed ? <span className="cr-chip cr-chip--ok">● Sözleşme imzalandı</span> : contracts.length ? <span className="cr-chip cr-chip--warn">Sözleşme taslak</span> : null}
              {next && <span className="cr-chip cr-chip--teal">{next.serviceName}</span>}
              {balance > 0 && <span className="cr-chip cr-chip--warn">Bakiyesi var</span>}
              {d.tags.map((t) => <span key={t} className="cr-chip cr-chip--muted">#{t}</span>)}
            </div>
            <p className="cd-meta">
              {d.eventDate && <span className="cd-event"><Svg d={I.cal} />{DATE_FMT.format(new Date(`${d.eventDate}T12:00:00+03:00`))}{eventLabel && <b>{eventLabel}</b>}</span>}
              {d.venue && <span><Svg d={I.pin} />{mapHref ? <a href={mapHref} target="_blank" rel="noopener noreferrer">{d.venue}</a> : d.venue}</span>}
              <span><Svg d={I.phone} />{phoneText}</span>
              {next && <span><Svg d={I.cal} />Sıradaki: {DATE_TIME_FMT.format(new Date(next.startsAt))}</span>}
              {d.createdAt && <span><Svg d={I.clock} />Kayıt: {DATE_FMT.format(new Date(d.createdAt))}</span>}
            </p>
          </div>
        </div>
        <nav className="cd-quick" aria-label="Hızlı işlemler">
          {!maskPhones && <a href={`tel:+${d.phone}`}><span aria-hidden="true"><Svg d={I.phone} /></span>Ara</a>}
          {!maskPhones && <a href={`https://wa.me/${d.phone}`} target="_blank" rel="noopener noreferrer" className="is-wa"><span aria-hidden="true"><Svg d={I.msg} /></span>WhatsApp</a>}
          {mapHref && <a href={mapHref} target="_blank" rel="noopener noreferrer"><span aria-hidden="true"><Svg d={I.pin} /></span>Konum</a>}
          <button type="button" className="is-pay" onClick={() => goFinance("tahsilat")}><span aria-hidden="true"><Svg d={I.wallet} /></span>Tahsilat</button>
          <button type="button" onClick={() => setEditing(true)}><span aria-hidden="true"><Svg d={I.edit} /></span>Düzenle</button>
        </nav>
        {plan && plan.items.length > 0 ? (
          <div className="cd-planbox">
            <dl className="cd-stats">
              <div><dt>Sözleşme tutarı</dt><dd>{TL(plan.totalTl)}</dd><span>{plan.items.length} dilim</span></div>
              <div><dt>Tahsil edilen</dt><dd className="is-in">{TL(plan.coveredTl)}</dd><span>{plan.items.filter((i) => i.status === "odendi").length} dilim ödendi</span></div>
              <div className={plan.remainingTl > 0 ? "is-due" : ""}><dt>Kalan</dt><dd>{TL(plan.remainingTl)}</dd><span>{plan.nextDue ? `Vade ${DATE_FMT.format(new Date(`${plan.nextDue.dueDate}T12:00:00+03:00`))}` : "Tamamlandı"}</span></div>
            </dl>
            <div className="cd-planbar"><span className="cr-bar" aria-hidden="true"><i style={{ width: `${plan.totalTl ? Math.round((plan.coveredTl / plan.totalTl) * 100) : 0}%` }} /></span><b>%{plan.totalTl ? Math.round((plan.coveredTl / plan.totalTl) * 100) : 0} tamamlandı</b><button type="button" onClick={() => setTab("finans")}>Detaylar →</button></div>
          </div>
        ) : (
        <dl className="cd-stats">
          <div><dt>Toplam ödeme</dt><dd>{lifetime === null ? "—" : TL(lifetime)}</dd><span>Kasaya giren</span></div>
          <div className={balance > 0 ? "is-due" : ""}><dt>Kalan bakiye</dt><dd>{TL(balance)}</dd><span>{account.open.length ? `${account.open.length} açık kalem` : "Borç yok"}</span></div>
          <div><dt>Planlı randevu</dt><dd>{upcoming.length}</dd><span>{d.history.length} toplam kayıt</span></div>
        </dl>
        )}
      </section>

      <nav className="cr-tabs cd-tabs" aria-label="Müşteri bölümleri">
        {([["genel", "Genel bakış"], ["randevu", `Randevular (${d.history.length})`], ["finans", "Finans & taksit"], ["sozlesme", `Sözleşmeler (${contracts.length})`]] as Array<[Tab, string]>).map(([k, l]) => (
          <button key={k} type="button" className="cr-tabs__btn" aria-pressed={tab === k} onClick={() => { setTab(k); setMode("ozet"); }}>{l}</button>
        ))}
      </nav>

      {tab === "genel" && (
        <div className="cd-grid">
          <div className="cd-main">
            {venue && venue.length > 0 && (
              <section className="ks-card">
                <header className="cd-card__head"><span className="cd-ico" aria-hidden="true"><Svg d={I.pkg} /></span><div><h2>Salon rezervasyonları</h2><p>Seanslı takvimden</p></div><span className="cr-chip cr-chip--muted">{venue.length} kayıt</span></header>
                <ul className="cd-venue">
                  {venue.map((v) => (
                    <li key={v.id}>
                      <a href={`/panel/${tenantId}/takvim?r=${v.id}`}>
                        <span className={`vc-stage vc-stage--${v.status === "iptal" ? "teklif" : v.stage}`}>{v.status === "iptal" ? "İptal" : stageLabel(v.stage)}</span>
                        <span className="cd-venue__main"><b>{new Date(`${v.date}T12:00:00Z`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" })} · {v.slot === "gece" ? "Gece" : "Gündüz"} · {v.hallName}</b>
                          <small>{[eventTypeLabel(v.eventType), v.packageName, v.guestCount ? `${v.guestCount} kişi` : "", v.contractNo ? `No ${v.contractNo}` : ""].filter(Boolean).join(" · ")}</small></span>
                        <span className="cd-venue__money"><b>{TL(v.priceTl)}</b>{v.stage !== "teklif" && v.status !== "iptal" && <small className={v.balanceTl > 0 ? "is-due" : "is-ok"}>{v.balanceTl > 0 ? `Kalan ${TL(v.balanceTl)}` : "Ödendi"}</small>}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {pkg && (
              <section className="ks-card">
                <header className="cd-card__head"><span className="cd-ico" aria-hidden="true"><Svg d={I.pkg} /></span><div><h2>Hizmet paketi kapsamı</h2><p>{pkg.name}{pkg.priceTl ? ` · ${TL(pkg.priceTl)}` : ""}</p></div>{pkg.upcoming && <span className="cr-chip cr-chip--ok">Aktif paket</span>}</header>
                {pkg.features.length === 0 && pkg.deliverables.length === 0 ? <p className="ca-muted">Bu paket için kapsam girilmemiş. Hizmetler sayfasından kapsam ve teslim ürünlerini ekleyebilirsiniz.</p> : (
                  <ul className="cd-scope">
                    {pkg.features.map((f, i) => <li key={`f${i}`}><Svg d={I.check} />{f}</li>)}
                    {pkg.deliverables.map((x, i) => <li key={`d${i}`}><Svg d={I.box} /><span>{x.name}</span>{x.qty && <small>{x.qty}</small>}</li>)}
                  </ul>
                )}
                {team.length > 0 && (
                  <div className="cd-team">
                    <span className="cd-team__avs">{team.slice(0, 3).map((t) => <StaffAvatar key={t.name} name={t.name} photo={t.photo} color={t.color} online={t.online} size={34} />)}</span>
                    <span className="cd-team__text"><strong>{team.map((t) => t.name).join(" & ")}</strong><small>{team.map((t) => t.role || "Personel").join(" · ")}</small></span>
                    <Link className="btn btn--ghost btn--sm" href={`/panel/${tenantId}/randevular`}>Takvimde gör</Link>
                  </div>
                )}
              </section>
            )}
            <section className="ks-card">
              <header className="cd-card__head"><span className="cd-ico"><Svg d={I.cal} /></span><div><h2>Randevular</h2><p>Yaklaşan ve geçmiş randevular</p></div><span className="cd-count">{d.history.length} kayıt</span></header>
              {d.history.length === 0 ? <p className="ca-muted">Henüz randevu yok.</p> : (
                <ul className="cd-appts">
                  {ordered.slice(0, 5).map((h) => {
                    const st = STATUS[h.status] ?? STATUS.onaylandi;
                    const future = h.status === "onaylandi" && new Date(h.startsAt).getTime() > now;
                    return (
                      <li key={h.id} className={future ? "is-next" : ""}>
                        <span className="cd-appts__ico" aria-hidden="true"><Svg d={I.cal} /></span>
                        <span className="cd-appts__text"><strong>{h.serviceName} <em className={`cr-chip ${h.status === "tamamlandi" ? "cr-chip--muted" : h.status === "onaylandi" ? "cr-chip--ok" : "cr-chip--warn"}`}>{st.label}</em></strong><small>{DATE_TIME_FMT.format(new Date(h.startsAt))}{h.staffId && staffNames[h.staffId] ? ` · ${staffNames[h.staffId]}` : ""}</small></span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {d.history.length > 5 && <button type="button" className="ap-link" onClick={() => setTab("randevu")}>Tüm randevuları gör ({d.history.length})</button>}
            </section>
            {notes && (
              <section className="ks-card">
                <header className="cd-card__head"><span className="cd-ico is-warn"><Svg d={I.note} /></span><div><h2>Müşteri notları</h2><p>Tercihler, hassasiyetler ve ekip için notlar</p></div></header>
                <CustomerNote tenantId={tenantId} phone={d.phone} initial={d.note} />
              </section>
            )}
          </div>
          <aside className="cd-side">
            <section className="ks-card">
              <header className="ks-card__head"><div><h2>İletişim bilgileri</h2></div></header>
              <a className="cd-contact" href={maskPhones ? undefined : `tel:+${d.phone}`}><span className="cd-ico"><Svg d={I.phone} /></span><span><small>Telefon</small><strong>{phoneText}</strong></span></a>
              <a className={`cd-contact${d.email ? "" : " is-empty"}`} href={d.email ? `mailto:${d.email}` : undefined}><span className="cd-ico"><Svg d={I.mail} /></span><span><small>E-posta</small><strong>{d.email || "Eklenmemiş"}</strong></span></a>
              {d.birthDate && <div className="cd-contact"><span className="cd-ico"><Svg d={I.cake} /></span><span><small>Doğum tarihi</small><strong>{DATE_FMT.format(new Date(`${d.birthDate}T12:00:00+03:00`))}</strong></span></div>}
            </section>
            <section className="ks-card">
              <header className="ks-card__head"><div><h2>Finansal özet</h2></div>{billed > 0 && <span className={`cr-chip ${balance > 0 ? "cr-chip--warn" : "cr-chip--ok"}`}>{balance > 0 ? (paid > 0 ? "Kısmi ödendi" : "Ödeme bekleniyor") : "Ödendi"}</span>}</header>
              <dl className="cd-fin">
                <div><dt>Açık kalemlerin toplamı</dt><dd>{TL(billed)}</dd></div>
                <div><dt>Bu kalemlere ödenen</dt><dd className="ks-in">−{TL(paid)}</dd></div>
              </dl>
              <div className="cd-due"><span><strong>Kalan bakiye</strong>{account.open[0] && <small>İlk vade: {DATE_FMT.format(new Date(account.open[0].date))}</small>}</span><b>{TL(balance)}</b></div>
              {plan?.nextDue && (
                <button type="button" className="cd-next-inst" onClick={() => setTab("finans")}>
                  <span><small>Sıradaki taksit</small><strong>{plan.nextDue.title} · {DATE_FMT.format(new Date(`${plan.nextDue.dueDate}T12:00:00+03:00`))}</strong></span>
                  <b className={plan.nextDue.status === "gecikti" ? "is-due" : ""}>{TL(plan.nextDue.amountTl - plan.nextDue.paidTl)}</b>
                </button>
              )}
              {billed > 0 && <div className="cd-progress"><span>Ödeme ilerlemesi</span><b>%{pct} tamamlandı</b><span className="cr-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span></div>}
              <button type="button" className="btn btn--primary" onClick={() => goFinance("tahsilat")}><Svg d={I.wallet} /> Ödeme / tahsilat kaydet</button>
            </section>
            <section className="ks-card">
              <header className="ks-card__head"><div><h2>Aktivite geçmişi</h2></div></header>
              {activity.length === 0 ? <p className="ca-muted">Henüz hareket yok.</p> : (
                <ol className="cd-timeline">
                  {activity.map((a, i) => <li key={i} className={`is-${a.tone}`}><strong>{a.title}</strong><small>{DATE_FMT.format(new Date(a.at))}{a.sub ? ` — ${a.sub}` : ""}</small></li>)}
                </ol>
              )}
            </section>
          </aside>
        </div>
      )}

      {tab === "randevu" && (
        <section className="ks-card">
          <header className="cd-card__head"><span className="cd-ico"><Svg d={I.cal} /></span><div><h2>Tüm randevular</h2><p>{d.history.length} kayıt</p></div><Link className="btn btn--ghost btn--sm" href={newAppt}>+ Yeni randevu</Link></header>
          {d.history.length === 0 ? <p className="ca-muted">Henüz randevu yok.</p> : (
            <ul className="cd-appts">
              {ordered.map((h) => {
                const st = STATUS[h.status] ?? STATUS.onaylandi;
                return (
                  <li key={h.id}>
                    <span className="cd-appts__ico" aria-hidden="true"><Svg d={I.cal} /></span>
                    <span className="cd-appts__text"><strong>{h.serviceName} <em className={`cr-chip ${h.status === "tamamlandi" ? "cr-chip--muted" : h.status === "onaylandi" ? "cr-chip--ok" : "cr-chip--warn"}`}>{st.label}</em></strong><small>{DATE_TIME_FMT.format(new Date(h.startsAt))}{h.staffId && staffNames[h.staffId] ? ` · ${staffNames[h.staffId]}` : ""}</small></span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {tab === "finans" && (
        <div className="cd-fin-tab">
          <InstallmentPlan tenantId={tenantId} phone={d.phone} name={d.name} plan={plan} canEdit={canPlan} maskPhones={maskPhones} payAccount={payAccount} onCollect={() => { setMode("tahsilat"); requestAnimationFrame(() => document.getElementById("cd-account")?.scrollIntoView({ behavior: "smooth", block: "start" })); }} />
          {payAccount && (
            <section className="ks-card">
              <header className="cd-card__head"><span className="cd-ico" aria-hidden="true"><Svg d={I.bank} /></span><div><h2>Stüdyo tahsilat hesabı</h2><p>Havale/EFT için müşteriyle paylaşın</p></div></header>
              <div className="cd-iban">
                <div className="cd-iban__top"><span>{payAccount.holder}</span><span>{payAccount.bank}</span></div>
                <div className="cd-iban__row"><code>{payAccount.iban.replace(/(.{4})/g, "$1 ").trim()}</code><button type="button" className="btn btn--ghost btn--sm" onClick={copyIban} aria-live="polite">{copied ? "Kopyalandı" : "Kopyala"}</button></div>
              </div>
            </section>
          )}
          <section className="ks-card">
          <header className="cd-card__head"><span className="cd-ico"><Svg d={I.wallet} /></span><div><h2>Hesap hareketleri</h2><p>Açık bakiye, satışlar ve ödeme geçmişi</p></div>
            <span className="cr-acts__row"><button type="button" className="btn btn--ghost btn--sm" onClick={() => setMode("satis")}>Satış yap</button><button type="button" className="btn btn--primary btn--sm" onClick={() => setMode("tahsilat")}>Tahsilat yap</button></span>
            </header>
            <div id="cd-account" />
            <CustomerAccount tenantId={tenantId} phone={d.phone} name={d.name} mode={mode} setMode={setMode} services={services} products={products} onBalance={(n) => { setBalance(n); }} />
          </section>
        </div>
      )}

      {tab === "sozlesme" && (
        <section className="ks-card">
          <header className="cd-card__head"><span className="cd-ico"><Svg d={I.doc} /></span><div><h2>Sözleşmeler</h2><p>Şablondan oluşturun, düzenleyin ve yazdırın</p></div></header>
          <CustomerContracts tenantId={tenantId} phone={d.phone} isOwner={isOwner} />
        </section>
      )}

      {editing && <CustomerEditSheet tenantId={tenantId} isOwner={isOwner} maskPhones={maskPhones} onClose={() => setEditing(false)}
        data={{ phone: d.phone, name: d.name, email: d.email, birthDate: d.birthDate, gender: d.gender, photo: d.photo, eventDate: d.eventDate, venue: d.venue, tags: d.tags, tcMasked: d.tcMasked, address: d.address }} />}
    </div>
  );
}
