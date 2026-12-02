"use client";

import Link from "next/link";
import { maskPhone } from "@/lib/phone-mask";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { InquiriesPanel, NotesPanel, type Inquiry, type Note } from "./SidePanels";

// Randevu takvimi: gün, hafta, ay ve liste görünümü; randevu detayı (ödeme, sonuç, taşıma, iptal)
// ve yeni randevu penceresi (müşteri seçme/oluşturma, hizmet, ürün, ödeme ve kalan bakiye).

export type View = "gun" | "hafta" | "ay" | "liste";
type Status = "onaylandi" | "tamamlandi" | "gelmedi" | "iptal";

export interface CalAppt {
  id: string;
  serviceName: string;
  staffId: string | null;
  staffName: string | null;
  customerName: string;
  customerPhone: string;
  startsAt: string;
  endsAt: string;
  status: Status;
  note: string;
  serviceTl: number;
  items: Array<{ name: string; qty: number; unitTl: number }>;
  payments: Array<{ amountTl: number; method: string; at: string }>;
  totalTl: number;
  paidTl: number;
  balanceTl: number;
  /** Başka personelin randevusu: "tüm takvimi görsün" yetkisiyle yalnızca görüntülenir. */
  readOnly?: boolean;
  /** Personelin takvim rengi (boşsa durum rengi kullanılır). */
  staffColor?: string;
}

interface Props {
  tenantId: string;
  view: View;
  day: string;
  today: string;
  rangeFrom: string;
  rangeTo: string;
  items: CalAppt[];
  services: Array<{ id: string; name: string; durationMin: number; priceTl: number }>;
  staff: Array<{ id: string; name: string; color?: string }>;
  products: Array<{ id: string; name: string; priceTl: number }> | null;
  customers: Array<{ phone: string; name: string }>;
  dayHours: Array<{ open: number; close: number } | null>;
  ownStaffOnly: boolean;
  /** Takvimde personel filtresi (sahip ya da tümünü görme yetkisi). */
  staffFilter: boolean;
  week: { from: string; to: string; today: number; total: number; occupancy: number | null };
  strip: Array<{ day: string; load: "kapali" | "bos" | "kismen" | "dolu"; count: number }>;
  maskPhones: boolean;
  todayFlow: CalAppt[];
  inquiries: Inquiry[] | null;
  notes: Note[];
  initialPhone?: string;
  initialName?: string;
}

const TZ = "+03:00";
const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(n);
const CLOCK = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const DAY_KEY = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Istanbul" });
const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("tr-TR", { ...opts, timeZone: "Europe/Istanbul" });
const F_LONG = fmt({ day: "numeric", month: "long", weekday: "long" });
const F_MONTH = fmt({ month: "long", year: "numeric" });
const F_SHORT = fmt({ day: "numeric", month: "short" });
const F_WD = fmt({ weekday: "short" });
const noon = (d: string) => new Date(`${d}T12:00:00${TZ}`);
const addDays = (d: string, n: number) => DAY_KEY.format(new Date(noon(d).getTime() + n * 86400000));
const weekday = (d: string) => noon(d).getUTCDay();
const mondayOf = (d: string) => addDays(d, -((weekday(d) + 6) % 7));
const dayOf = (iso: string) => DAY_KEY.format(new Date(iso));
const minutes = (a: CalAppt) => Math.round((new Date(a.endsAt).getTime() - new Date(a.startsAt).getTime()) / 60000);
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const METHOD: Record<string, string> = { nakit: "Nakit", kart: "Kart", havale: "Havale" };
const STATUS: Record<Status, string> = { onaylandi: "Onaylı", tamamlandi: "Tamamlandı", gelmedi: "Gelmedi", iptal: "İptal" };
const FIELD: Record<string, string> = {
  serviceId: "hizmet", date: "tarih", time: "saat", customerName: "müşteri adı", customerPhone: "telefon", staffId: "personel",
  items: "ürünler", note: "not", customerEmail: "e-posta", "payment.amountTl": "ödeme tutarı (kalan bakiyeyi aşamaz)", "payment.method": "ödeme yöntemi",
};

// Personel rengi: satır/kart kenar şeridi (CSS --st-c).
const staffStyle = (a: CalAppt): React.CSSProperties | undefined => (a.staffColor ? ({ "--st-c": a.staffColor } as React.CSSProperties) : undefined);

function timesFor(hours: { open: number; close: number } | null, durationMin = 30): string[] {
  if (!hours) return [];
  const out: string[] = [];
  for (let m = hours.open; m + Math.min(durationMin, 30) <= hours.close; m += 30) out.push(hhmm(m));
  return out;
}

async function readError(res: Response): Promise<string> {
  if (res.status === 409) return "Bu saat dolu. Başka bir saat ya da personel seçin.";
  if (res.status === 403) return "Bu işlem için yetkiniz yok.";
  if (res.status === 404) return "Randevu bulunamadı ya da artık değiştirilemez.";
  const data = (await res.json().catch(() => ({}))) as { fields?: string[] };
  if (res.status === 422 && data.fields?.length) return `Lütfen kontrol edin: ${data.fields.map((f) => FIELD[f] ?? f).join(", ")}.`;
  return "İşlem tamamlanamadı.";
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input, select, button, textarea")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; prev?.focus(); };
  }, [onClose]);
  return (
    <div className="ap-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className={`ap-modal${wide ? " ap-modal--wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="ap-modal__head">
          <h2>{title}</h2>
          <button type="button" className="ap-icon-btn" onClick={onClose} aria-label="Kapat"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        </div>
        {children}
      </div>
    </div>
  );
}

// Sağdan açılan çekmece: üst başlık, kaydırılan içerik, altta sabit işlem çubuğu.
function Drawer({ eyebrow, subtitle, title, desc, onClose, children }: { eyebrow: string; subtitle?: string; title: string; desc?: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>(".dr-body input, .dr-body select, .dr-body button")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; prev?.focus(); };
  }, [onClose]);
  return (
    <div className="dr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="dr" role="dialog" aria-modal="true" aria-label={title}>
        <header className="dr-head">
          <div>
            <p className="dr-eyebrow"><span>{eyebrow}</span>{subtitle}</p>
            <h2>{title}</h2>
            {desc && <p className="dr-desc">{desc}</p>}
          </div>
          <button type="button" className="ap-icon-btn" onClick={onClose} aria-label="Kapat"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        </header>
        <div className="dr-body">{children}</div>
      </div>
    </div>
  );
}

export function AppointmentCalendar(p: Props) {
  const router = useRouter();
  const base = `/panel/${p.tenantId}/randevular`;
  const api = `/api/tenants/${p.tenantId}/appointments`;
  const [q, setQ] = useState("");
  const [staffFilter, setStaffFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | Status>("");
  const [serviceFilter, setServiceFilter] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState<{ date: string; time?: string } | null>(p.initialPhone || p.initialName ? { date: p.day } : null);
  // Mobil "+" menüsünden gelen "yeni randevu" isteği (adres: ?yeni=1&n=…).
  const sp = useSearchParams();
  const wantNew = sp.get("yeni") === "1" ? sp.get("n") ?? "1" : null;
  useEffect(() => { if (wantNew) setCreating({ date: p.day < p.today ? p.today : p.day }); }, [wantNew]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase("tr-TR");
    const digits = q.replace(/\D/g, "");
    return p.items.filter((a) =>
      (!staffFilter || a.staffId === staffFilter) &&
      (!serviceFilter || a.serviceName === serviceFilter) &&
      (!statusFilter || a.status === statusFilter) &&
      (!needle || a.customerName.toLocaleLowerCase("tr-TR").includes(needle) || a.serviceName.toLocaleLowerCase("tr-TR").includes(needle) || (!p.maskPhones && digits.length >= 3 && a.customerPhone.includes(digits))));
  }, [p.items, q, staffFilter, statusFilter, serviceFilter]);
  const byDay = useMemo(() => {
    const m = new Map<string, CalAppt[]>();
    for (const a of shown) { const k = dayOf(a.startsAt); m.set(k, [...(m.get(k) ?? []), a]); }
    return m;
  }, [shown]);
  const active = shown.filter((a) => a.status !== "iptal");
  const totals = { count: active.length, total: active.reduce((s, a) => s + a.totalTl, 0), balance: active.filter((a) => a.status === "onaylandi").reduce((s, a) => s + a.balanceTl, 0) };

  const step = p.view === "gun" ? 1 : p.view === "hafta" ? 7 : p.view === "liste" ? 30 : 0;
  const shiftMonth = (d: string, n: number) => {
    const y = Number(d.slice(0, 4)); const m = Number(d.slice(5, 7)) - 1 + n;
    const t = new Date(Date.UTC(y, m, 1));
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-01`;
  };
  const prev = step ? addDays(p.day, -step) : shiftMonth(p.day, -1);
  const next = step ? addDays(p.day, step) : shiftMonth(p.day, 1);
  const href = (view: View, day: string) => `${base}?gorunum=${view}&gun=${day}`;
  const title = p.view === "gun" ? F_LONG.format(noon(p.day))
    : p.view === "ay" ? F_MONTH.format(noon(p.day))
    : `${F_SHORT.format(noon(p.rangeFrom))} – ${F_SHORT.format(noon(addDays(p.rangeTo, -1)))}`;
  const open = p.items.find((a) => a.id === openId) ?? p.todayFlow.find((a) => a.id === openId) ?? null;
  const newAt = (date: string, time?: string) => setCreating({ date: date < p.today ? p.today : date, time });

  const serviceNames = [...new Set(p.services.map((x) => x.name))];
  const eyebrow = { gun: "Günlük planlama", hafta: "Haftalık planlama", ay: "Aylık planlama", liste: "Randevu listesi" }[p.view];
  const flow = p.todayFlow.filter((a) => a.status === "onaylandi");
  const [moveMsg, setMoveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Sürükle-bırak taşıma: aynı uç (PATCH tarih/saat) kullanılır; çakışma ve çalışma saati sunucuda denetlenir.
  async function move(id: string, date: string, time: string) {
    setMoveMsg(null);
    const res = await fetch(`${api}/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date, time }) });
    if (res.ok) { setMoveMsg({ ok: true, text: `Randevu ${F_SHORT.format(noon(date))} ${time} saatine taşındı.` }); router.refresh(); }
    else setMoveMsg({ ok: false, text: await readError(res) });
  }

  return (
    <div className="ap">
      <header className="ap-head">
        <div className="ap-head__text">
          <p className="ap-eyebrow"><span>{eyebrow}</span><i aria-hidden="true" />{totals.count} randevu gösteriliyor</p>
          <h1 className="ap-title">Randevular &amp; Takvim</h1>
        </div>
        <div className="ap-head__actions">
          <Link className="ap-sync" href={`/panel/${p.tenantId}/ayarlar#takvim`}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 1-15.5 6.2M3 12A9 9 0 0 1 18.5 5.8M18 2v4h-4M6 22v-4h4" /></svg>
            <span>Takvim senkronizasyonu</span><small>Google / Apple</small>
          </Link>
          <button type="button" className="btn btn--primary ap-new" onClick={() => newAt(p.view === "gun" ? p.day : p.today)}>+ Yeni randevu oluştur</button>
        </div>
      </header>

      <section className="ap-hero" aria-label="Haftalık özet">
        <div className="ap-hero__main">
          <p className="ap-hero__eyebrow">{F_SHORT.format(noon(p.week.from))} – {F_SHORT.format(noon(addDays(p.week.to, -1)))} · Haftalık durum özeti</p>
          <p className="ap-hero__title">{p.week.total > 0
            ? <>Bu hafta toplam <em>{p.week.total} randevu</em> planlandı{flow.length ? <>; bugün <strong>{flow.length} randevu</strong> sizi bekliyor.</> : "."}</>
            : <>Bu hafta henüz randevu yok. Yeni randevularla takviminizi doldurun.</>}</p>
          <div className="ap-hero__actions">
            <Link className="db-btn db-btn--light" href={href("gun", p.today)}>Bugünün akışı</Link>
            <Link className="db-btn db-btn--ghost" href={href("hafta", p.today)}>Bu haftayı göster</Link>
            <Link className="db-btn db-btn--ghost" href={`/panel/${p.tenantId}/raporlar?donem=hafta`}>Haftalık rapor</Link>
          </div>
        </div>
        <dl className="ap-hero__stats">
          <div><dt>Bugün</dt><dd>{p.week.today}</dd><span>randevu</span></div>
          <div><dt>Bu hafta</dt><dd>{p.week.total}</dd><span>toplam</span></div>
          <div><dt>Doluluk</dt><dd>{p.week.occupancy === null ? "—" : `%${Math.round(p.week.occupancy * 100)}`}</dd><span>kapasite</span></div>
        </dl>
      </section>

      {/* Mobil hafta şeridi (Stitch "Mobil Randevular & Takvim"): güne dokununca günlük akış açılır. */}
      <nav className="ap-mstrip" aria-label="Hafta">
        <div className="ap-mstrip__head">
          <Link className="ap-icon-btn ap-icon-btn--box" href={href("gun", addDays(p.strip[0].day, -7))} aria-label="Önceki hafta">‹</Link>
          <strong>{F_MONTH.format(noon(p.day))}</strong>
          <Link className="ap-icon-btn ap-icon-btn--box" href={href("gun", addDays(p.strip[0].day, 7))} aria-label="Sonraki hafta">›</Link>
        </div>
        <ol className="ap-mstrip__days">
          {p.strip.map((d) => (
            <li key={d.day}>
              <Link href={href("gun", d.day)} aria-current={p.view === "gun" && d.day === p.day ? "date" : undefined} className={d.day === p.today ? "is-today" : undefined}
                aria-label={`${F_LONG.format(noon(d.day))}: ${d.load === "kapali" ? "kapalı" : `${d.count} randevu`}`}>
                <small>{F_WD.format(noon(d.day)).replace(".", "")}</small>
                <b>{Number(d.day.slice(8))}</b>
                <i className={`ap-load ap-load--${d.load}`} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ol>
        <ul className="ap-mstrip__legend" aria-hidden="true">
          <li><i className="ap-load ap-load--bos" />Müsait</li><li><i className="ap-load ap-load--kismen" />Kısmen</li><li><i className="ap-load ap-load--dolu" />Dolu</li>
        </ul>
      </nav>

      {/* Mobil: personel çipleri (Stitch "Mobil Randevular & Takvim"). */}
      {p.staffFilter && p.staff.length > 0 && (
        <div className="ap-mstaff" role="group" aria-label="Personele göre süz">
          <button type="button" aria-pressed={staffFilter === ""} onClick={() => setStaffFilter("")}><i aria-hidden="true">{p.staff.length}</i><span>Tümü</span></button>
          {p.staff.map((x) => (
            <button key={x.id} type="button" aria-pressed={staffFilter === x.id} onClick={() => setStaffFilter(staffFilter === x.id ? "" : x.id)}>
              <i aria-hidden="true" style={x.color ? { background: x.color } : undefined}>{x.name.split(" ").map((w) => w[0]).join("").slice(0, 2).toLocaleUpperCase("tr-TR")}</i><span>{x.name.split(" ")[0]}</span>
            </button>
          ))}
        </div>
      )}

      <div className={`ap-tool${p.view === "gun" ? " is-gun" : ""}${filtersOpen ? " is-open" : ""}`}>
        <div className="ap-tool__row">
          <div className="ap-tabs" role="tablist" aria-label="Görünüm">
            {(["ay", "hafta", "gun", "liste"] as View[]).map((v) => (
              <Link key={v} role="tab" aria-selected={p.view === v} className="ap-tab" href={href(v, p.day)}>{{ gun: "Gün", hafta: "Hafta", ay: "Ay", liste: "Liste" }[v]}</Link>
            ))}
          </div>
          <button type="button" className="ap-ftoggle" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((v) => !v)}>
            Filtre{(serviceFilter ? 1 : 0) + (statusFilter ? 1 : 0) > 0 ? ` (${(serviceFilter ? 1 : 0) + (statusFilter ? 1 : 0)})` : ""}
          </button>
          <div className="ap-tool__filters">
            <select className="ap-input ap-pill" value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)} aria-label="Hizmet">
              <option value="">Tüm hizmetler ({serviceNames.length})</option>
              {serviceNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            {p.staffFilter && p.staff.length > 0 && (
              <select className="ap-input ap-pill" value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)} aria-label="Personel">
                <option value="">Tüm ekip ({p.staff.length})</option>
                {p.staff.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            )}
            <select className="ap-input ap-pill" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "" | Status)} aria-label="Durum">
              <option value="">Durum: Tümü</option>
              {(Object.keys(STATUS) as Status[]).map((x) => <option key={x} value={x}>{STATUS[x]}</option>)}
            </select>
          </div>
        </div>
        <div className="ap-tool__row">
          <div className="ap-bar__nav">
            <Link className="ap-icon-btn ap-icon-btn--box" href={href(p.view, prev)} aria-label="Önceki">‹</Link>
            <Link className="ap-btn" href={href(p.view, p.today)}>Bugün</Link>
            <Link className="ap-icon-btn ap-icon-btn--box" href={href(p.view, next)} aria-label="Sonraki">›</Link>
            <strong className="ap-bar__title">{title}</strong>
          </div>
          <div className="ap-tool__search">
            <input className="ap-input" type="search" placeholder="Ad, hizmet veya telefon ara…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Randevu ara" />
            <p className="ap-sum"><strong>{TL(totals.total)}</strong> tutar{totals.balance > 0 && <> · <strong>{TL(totals.balance)}</strong> kalan</>}</p>
          </div>
        </div>
      </div>

      {p.view === "gun" && (
        <div className="ap-mday">
          <div><strong>{F_LONG.format(noon(p.day)).replace(/^(\d+ \S+) (\S+)$/, "$1, $2")}</strong><span>{(() => { const h = p.dayHours[weekday(p.day)]; return h ? `${hhmm(h.open)} – ${hhmm(h.close)}` : "Kapalı"; })()}</span></div>
          {p.day >= p.today && <button type="button" onClick={() => newAt(p.day)} aria-label="Bu güne randevu ekle">+</button>}
        </div>
      )}

      <div className="ap-layout ap-layout--side">
      <div className="ap-layout__main">
      {p.view === "gun" && <DayView appts={byDay.get(p.day) ?? []} hours={p.dayHours[weekday(p.day)]} onOpen={setOpenId} onNew={(t) => newAt(p.day, t)} past={p.day < p.today} />}
      {p.view === "hafta" && (
        <>
          {moveMsg && <p role="status" className={moveMsg.ok ? "te-ok" : "ap-error"}>{moveMsg.text}</p>}
          <TimeGrid from={p.rangeFrom} today={p.today} byDay={byDay} hours={p.dayHours} onOpen={setOpenId} onNew={(d, t) => newAt(d, t)} onMove={move} dayHref={(d) => href("gun", d)} />
          <WeekView from={p.rangeFrom} today={p.today} byDay={byDay} onOpen={setOpenId} onNew={(d) => newAt(d)} dayHref={(d) => href("gun", d)} />
        </>
      )}
      {p.view === "ay" && <MonthView from={p.rangeFrom} month={p.day.slice(0, 7)} today={p.today} byDay={byDay} dayHref={(d) => href("gun", d)} onOpen={setOpenId} />}
      {p.view === "liste" && <ListView from={p.rangeFrom} to={p.rangeTo} byDay={byDay} onOpen={setOpenId} />}

      <ul className="ap-legend" aria-label="Durum renkleri">
        {(Object.keys(STATUS) as Status[]).map((s) => <li key={s}><i className={`ap-dot ap-dot--${s}`} />{STATUS[s]}</li>)}
        {p.view === "hafta" && <li className="ap-legend__hint">Onaylı randevuları sürükleyerek başka bir güne veya saate taşıyabilirsiniz.</li>}
      </ul>
      </div>
      {(
        <aside className="ap-side" aria-label="Günün akışı, talepler ve notlar">
          <section className={`ap-flow${p.view === "gun" && p.day === p.today ? " is-dup" : ""}`}>
            <header><h2><i aria-hidden="true" />Günün akışı</h2><span>{F_SHORT.format(noon(p.today))} {F_WD.format(noon(p.today))}</span></header>
            {flow.length === 0 ? <p className="ap-flow__empty">Bugün için bekleyen randevu yok.</p> : flow.map((a) => {
              const wa = p.maskPhones ? null : waHref(a.customerPhone);
              return (
                <article key={a.id} className="ap-flow__item">
                  <div className="ap-flow__top">
                    <span className="ap-flow__time">{CLOCK.format(new Date(a.startsAt))} – {CLOCK.format(new Date(a.endsAt))}</span>
                    {a.staffName && <span className="ap-flow__avatar" title={a.staffName}>{a.staffName.split(" ").map((w) => w[0]).join("").slice(0, 2).toLocaleUpperCase("tr-TR")}</span>}
                  </div>
                  <strong>{a.serviceName}</strong>
                  <span>{a.customerName}{a.balanceTl > 0 ? ` · Kalan ${TL(a.balanceTl)}` : ""}</span>
                  <div className="ap-flow__actions">
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpenId(a.id)}>Detayları gör</button>
                    {wa && <a className="ap-icon-btn ap-icon-btn--box" href={wa} target="_blank" rel="noopener noreferrer" aria-label={`${a.customerName} ile WhatsApp'tan yazış`}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg></a>}
                  </div>
                </article>
              );
            })}
          </section>
          {p.inquiries && <InquiriesPanel tenantId={p.tenantId} items={p.inquiries} />}
          <NotesPanel tenantId={p.tenantId} initial={p.notes} />
        </aside>
      )}
      </div>

      {open && <Detail a={open} api={api} hours={p.dayHours} today={p.today} maskPhones={p.maskPhones} onClose={() => setOpenId(null)} onDone={() => router.refresh()} />}
      {creating && (
        <NewAppointment
          {...p}
          api={api}
          date={creating.date}
          time={creating.time}
          onClose={() => setCreating(null)}
          onCreated={(d) => { setCreating(null); router.push(href(p.view, d)); router.refresh(); }}
        />
      )}
    </div>
  );
}

function ApptCard({ a, onOpen, compact }: { a: CalAppt; onOpen: (id: string) => void; compact?: boolean }) {
  return (
    <button type="button" className={`ap-card ap-card--${a.status}${compact ? " ap-card--compact" : ""}${a.readOnly ? " is-ro" : ""}`} style={staffStyle(a)} onClick={() => onOpen(a.id)}>
      <span className="ap-card__time">{CLOCK.format(new Date(a.startsAt))}</span>
      <span className="ap-card__name">{a.customerName}</span>
      {!compact && <span className="ap-card__meta">{[a.serviceName, a.staffName].filter(Boolean).join(" · ")}</span>}
    </button>
  );
}

function Row({ a, onOpen }: { a: CalAppt; onOpen: (id: string) => void }) {
  return (
    <li>
      <button type="button" className={`ap-row ap-row--${a.status}${a.readOnly ? " is-ro" : ""}`} style={staffStyle(a)} onClick={() => onOpen(a.id)}>
        <span className="ap-row__time"><strong>{CLOCK.format(new Date(a.startsAt))}</strong><span className="ap-row__dur">{minutes(a)} dk</span><span className="ap-row__end">{CLOCK.format(new Date(a.endsAt))}</span></span>
        <span className="ap-row__body">
          <strong>{a.customerName}</strong>
          <span className="ap-row__meta">{[a.serviceName, a.staffName, a.items.length ? `${a.items.reduce((s, i) => s + i.qty, 0)} ürün` : null].filter(Boolean).join(" · ")}</span>
          <span className="ap-row__mmeta">{[a.staffName, a.serviceName].filter(Boolean).join(" • ")}</span>
        </span>
        <span className="ap-row__money">
          <strong>{TL(a.totalTl)}</strong>
          {a.status === "onaylandi" && a.balanceTl > 0 && a.paidTl > 0 && <span>Kalan {TL(a.balanceTl)}</span>}
          {a.status === "onaylandi" && a.balanceTl <= 0 && a.totalTl > 0 && <span>Ödendi</span>}
        </span>
        <span className={`ap-chip ap-chip--${a.status}`}>{STATUS[a.status]}</span>
      </button>
    </li>
  );
}

function Empty({ text, action }: { text: string; action?: React.ReactNode }) {
  return <div className="ap-empty"><p>{text}</p>{action}</div>;
}

function DayView({ appts, hours, onOpen, onNew, past }: { appts: CalAppt[]; hours: { open: number; close: number } | null; onOpen: (id: string) => void; onNew: (t?: string) => void; past: boolean }) {
  return (
    <section className="ap-panel" aria-label="Günlük program">
      {hours === null && <p className="ap-note">Bu gün işletme kapalı.</p>}
      {appts.length ? <ul className="ap-rows">{appts.map((a) => <Row key={a.id} a={a} onOpen={onOpen} />)}</ul>
        : <Empty text="Bu gün için randevu yok." action={!past && hours ? <button type="button" className="btn btn--ghost btn--sm" onClick={() => onNew()}>Randevu ekle</button> : undefined} />}
    </section>
  );
}

// Saat çizelgesi (masaüstü hafta görünümü): randevular başlangıç saatine ve süresine göre yerleşir; çakışanlar yan yana.
const PX_PER_MIN = 1.1;
function TimeGrid({ from, today, byDay, hours, onOpen, onNew, onMove, dayHref }: { from: string; today: string; byDay: Map<string, CalAppt[]>; hours: Props["dayHours"]; onOpen: (id: string) => void; onNew: (d: string, t?: string) => void; onMove: (id: string, date: string, time: string) => void; dayHref: (d: string) => string }) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<{ day: string; min: number } | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const minOf = (iso: string) => { const [h, m] = CLOCK.format(new Date(iso)).split(":").map(Number); return h * 60 + m; };
  let start = 24 * 60, end = 0;
  for (const d of days) {
    const h = hours[weekday(d)];
    if (h) { start = Math.min(start, h.open); end = Math.max(end, h.close); }
    for (const a of byDay.get(d) ?? []) { start = Math.min(start, minOf(a.startsAt)); end = Math.max(end, minOf(a.startsAt) + minutes(a)); }
  }
  if (end <= start) { start = 9 * 60; end = 18 * 60; }
  start = Math.floor(start / 60) * 60; end = Math.ceil(end / 60) * 60;
  const hourMarks = Array.from({ length: (end - start) / 60 }, (_, i) => start + i * 60);
  const height = (end - start) * PX_PER_MIN;
  const lanes = (list: CalAppt[]) => {
    const sorted = [...list].sort((x, y) => x.startsAt.localeCompare(y.startsAt));
    const ends: number[] = [];
    const out = new Map<string, number>();
    for (const a of sorted) {
      const s0 = minOf(a.startsAt);
      let lane = ends.findIndex((e) => e <= s0);
      if (lane === -1) { lane = ends.length; ends.push(0); }
      ends[lane] = s0 + minutes(a);
      out.set(a.id, lane);
    }
    return { out, count: Math.max(1, ends.length) };
  };
  return (
    <section className="ap-grid" aria-label="Haftalık saat çizelgesi">
      <div className="ap-grid__head">
        <span className="ap-grid__corner">Saat</span>
        {days.map((d) => (
          <Link key={d} href={dayHref(d)} className={`ap-grid__day${d === today ? " is-today" : ""}`}>
            <span>{F_WD.format(noon(d))}</span><strong>{Number(d.slice(8))}</strong>
          </Link>
        ))}
      </div>
      <div className="ap-grid__body" style={{ height }}>
        <div className="ap-grid__hours">
          {hourMarks.map((m) => <span key={m} style={{ top: (m - start) * PX_PER_MIN }}>{hhmm(m)}</span>)}
        </div>
        {days.map((d) => {
          const list = (byDay.get(d) ?? []).filter((a) => a.status !== "iptal");
          const { out, count } = lanes(list);
          const h = hours[weekday(d)];
          return (
            <div key={d} className={`ap-grid__col${d === today ? " is-today" : ""}${h ? "" : " is-closed"}`}
              onDragOver={(e) => {
                if (!dragId || d < today || !h) return;
                e.preventDefault();
                const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                const min = Math.max(start, Math.min(end - 30, start + Math.round(y / PX_PER_MIN / 30) * 30));
                if (dropAt?.day !== d || dropAt.min !== min) setDropAt({ day: d, min });
              }}
              onDragLeave={() => setDropAt(null)}
              onDrop={(e) => {
                e.preventDefault();
                if (dragId && dropAt && dropAt.day === d) onMove(dragId, d, hhmm(dropAt.min));
                setDragId(null); setDropAt(null);
              }}>
              {dropAt?.day === d && <span className="ap-grid__drop" style={{ top: (dropAt.min - start) * PX_PER_MIN }}>{hhmm(dropAt.min)}</span>}
              {hourMarks.map((m) => (
                <button key={m} type="button" className="ap-grid__slot" style={{ top: (m - start) * PX_PER_MIN, height: 60 * PX_PER_MIN }}
                  disabled={d < today || !h || m < h.open || m >= h.close} onClick={() => onNew(d, hhmm(m))} aria-label={`${F_LONG.format(noon(d))} ${hhmm(m)} için randevu ekle`} />
              ))}
              {list.map((a) => {
                const top = (minOf(a.startsAt) - start) * PX_PER_MIN;
                const ht = Math.max(34, minutes(a) * PX_PER_MIN - 4);
                const lane = out.get(a.id) ?? 0;
                return (
                  <button key={a.id} type="button" className={`ap-ev ap-ev--${a.status}${dragId === a.id ? " is-dragging" : ""}${a.readOnly ? " is-ro" : ""}`} onClick={() => onOpen(a.id)}
                    draggable={!a.readOnly && a.status === "onaylandi" && new Date(a.startsAt).getTime() > Date.now()}
                    onDragStart={(e) => { setDragId(a.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", a.id); }}
                    onDragEnd={() => { setDragId(null); setDropAt(null); }}
                    style={{ ...staffStyle(a), top: top + 2, height: ht, left: `calc(${(lane / count) * 100}% + 3px)`, width: `calc(${100 / count}% - 6px)` }}>
                    <span className="ap-ev__time">{CLOCK.format(new Date(a.startsAt))} – {CLOCK.format(new Date(a.endsAt))}</span>
                    <span className="ap-ev__title">{a.serviceName}</span>
                    {ht > 60 && <span className="ap-ev__meta">{a.customerName}</span>}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function WeekView({ from, today, byDay, onOpen, onNew, dayHref }: { from: string; today: string; byDay: Map<string, CalAppt[]>; onOpen: (id: string) => void; onNew: (d: string) => void; dayHref: (d: string) => string }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  return (
    <section className="ap-week" aria-label="Haftalık program">
      {days.map((d) => {
        const list = byDay.get(d) ?? [];
        return (
          <div key={d} className={`ap-week__col${d === today ? " is-today" : ""}`}>
            <div className="ap-week__head">
              <Link href={dayHref(d)}><span>{F_WD.format(noon(d))}</span><strong>{Number(d.slice(8))}</strong></Link>
              {d >= today && <button type="button" className="ap-icon-btn ap-icon-btn--sm" onClick={() => onNew(d)} aria-label={`${F_LONG.format(noon(d))} için randevu ekle`}>+</button>}
            </div>
            <div className="ap-week__list">
              {list.length ? list.map((a) => <ApptCard key={a.id} a={a} onOpen={onOpen} />) : <span className="ap-week__empty">—</span>}
            </div>
          </div>
        );
      })}
    </section>
  );
}

function MonthView({ from, month, today, byDay, dayHref, onOpen }: { from: string; month: string; today: string; byDay: Map<string, CalAppt[]>; dayHref: (d: string) => string; onOpen: (id: string) => void }) {
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i));
  const heads = days.slice(0, 7).map((d) => F_WD.format(noon(d)));
  return (
    <section className="ap-month" aria-label="Aylık takvim">
      {heads.map((h) => <div key={h} className="ap-month__wd">{h}</div>)}
      {days.map((d) => {
        const list = (byDay.get(d) ?? []).filter((a) => a.status !== "iptal");
        const out = d.slice(0, 7) !== month;
        return (
          <div key={d} className={`ap-month__cell${out ? " is-out" : ""}${d === today ? " is-today" : ""}`}>
            <Link className="ap-month__num" href={dayHref(d)} aria-label={`${F_LONG.format(noon(d))}, ${list.length} randevu`}>{Number(d.slice(8))}</Link>
            <div className="ap-month__items">
              {list.slice(0, 3).map((a) => <ApptCard key={a.id} a={a} onOpen={onOpen} compact />)}
              {list.length > 3 && <Link className="ap-month__more" href={dayHref(d)}>+{list.length - 3} daha</Link>}
            </div>
            {list.length > 0 && <span className="ap-month__count" aria-hidden="true">{list.length}</span>}
          </div>
        );
      })}
    </section>
  );
}

function ListView({ from, to, byDay, onOpen }: { from: string; to: string; byDay: Map<string, CalAppt[]>; onOpen: (id: string) => void }) {
  const days: string[] = [];
  for (let d = from; d < to; d = addDays(d, 1)) if (byDay.get(d)?.length) days.push(d);
  if (!days.length) return <section className="ap-panel"><Empty text="Bu aralıkta randevu yok." /></section>;
  return (
    <section className="ap-list" aria-label="Randevu listesi">
      {days.map((d) => (
        <div key={d} className="ap-panel">
          <h3 className="ap-list__day">{F_LONG.format(noon(d))} <span>{byDay.get(d)!.length} randevu</span></h3>
          <ul className="ap-rows">{byDay.get(d)!.map((a) => <Row key={a.id} a={a} onOpen={onOpen} />)}</ul>
        </div>
      ))}
    </section>
  );
}

function waHref(phone: string) {
  const d = phone.replace(/\D/g, "");
  return d.length >= 10 ? `https://wa.me/${d}` : null;
}

function Detail({ a, api, hours, today, maskPhones, onClose, onDone }: { a: CalAppt; api: string; hours: Props["dayHours"]; today: string; maskPhones: boolean; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pay, setPay] = useState(a.balanceTl > 0 ? String(a.balanceTl) : "");
  const [method, setMethod] = useState("nakit");
  const [moving, setMoving] = useState(false);
  const [mDate, setMDate] = useState(dayOf(a.startsAt) < today ? today : dayOf(a.startsAt));
  const [mTime, setMTime] = useState(CLOCK.format(new Date(a.startsAt)));
  const editable = a.status === "onaylandi" && !a.readOnly;
  const wa = maskPhones ? null : waHref(a.customerPhone);

  async function call(url: string, verb: string, body: unknown, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true); setError(null);
    const res = await fetch(url, { method: verb, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
    setBusy(false);
    if (res.ok) { onDone(); if (verb !== "POST") onClose(); else setPay(""); } else setError(await readError(res));
  }

  return (
    <Modal title={a.customerName} onClose={onClose}>
      <div className="ap-detail">
        <p className="ap-detail__when">
          <strong>{F_LONG.format(new Date(a.startsAt))} · {CLOCK.format(new Date(a.startsAt))}–{CLOCK.format(new Date(a.endsAt))}</strong>
          <span className={`ap-chip ap-chip--${a.status}`}>{STATUS[a.status]}</span>
        </p>
        <dl className="ap-dl">
          <dt>Hizmet</dt><dd>{a.serviceName}</dd>
          <dt>Personel</dt><dd>{a.staffName ?? "Atanmadı"}</dd>
          <dt>Telefon</dt><dd>{maskPhones ? maskPhone(a.customerPhone) : <a href={`tel:+${a.customerPhone}`}>+{a.customerPhone}</a>}{wa && <> · <a href={wa} target="_blank" rel="noopener noreferrer">WhatsApp</a></>}</dd>
          {a.note && <><dt>Not</dt><dd>{a.note}</dd></>}
        </dl>

        <div className="ap-bill">
          <div className="ap-bill__row"><span>{a.serviceName}</span><span>{TL(a.serviceTl)}</span></div>
          {a.items.map((i, k) => <div key={k} className="ap-bill__row"><span>{i.name} × {i.qty}</span><span>{TL(i.qty * i.unitTl)}</span></div>)}
          <div className="ap-bill__row ap-bill__row--total"><span>Toplam</span><span>{TL(a.totalTl)}</span></div>
          {a.payments.map((x, k) => <div key={k} className="ap-bill__row ap-bill__row--muted"><span>Ödeme · {METHOD[x.method] ?? x.method} · {F_SHORT.format(new Date(x.at))}</span><span>−{TL(x.amountTl)}</span></div>)}
          <div className="ap-bill__row ap-bill__row--balance"><span>Kalan bakiye</span><span>{TL(Math.max(0, a.balanceTl))}</span></div>
        </div>

        {editable && a.balanceTl > 0 && (
          <form className="ap-pay" onSubmit={(e) => { e.preventDefault(); call(`${api}/${a.id}/payments`, "POST", { amountTl: Number(pay.replace(",", ".")), method }); }}>
            <label className="ap-field">Ödeme al
              <input className="ap-input" inputMode="decimal" value={pay} onChange={(e) => setPay(e.target.value)} placeholder="Tutar" required />
            </label>
            <label className="ap-field">Yöntem
              <select className="ap-input" value={method} onChange={(e) => setMethod(e.target.value)}>
                {Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>Ödemeyi kaydet</button>
          </form>
        )}

        {editable && moving && (
          <div className="ap-pay">
            <label className="ap-field">Yeni tarih<input className="ap-input" type="date" min={today} value={mDate} onChange={(e) => setMDate(e.target.value)} /></label>
            <label className="ap-field">Saat
              <select className="ap-input" value={mTime} onChange={(e) => setMTime(e.target.value)}>
                {timesFor(hours[weekday(mDate)]).map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={() => call(`${api}/${a.id}`, "PATCH", { date: mDate, time: mTime })}>Taşı</button>
          </div>
        )}

        {a.readOnly && <p className="ca-muted">Bu randevu başka bir personele ait; yalnızca görüntüleyebilirsiniz.</p>}
        {error && <p role="alert" className="ap-error">{error}</p>}

        {editable && (
          <div className="ap-actions">
            <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={() => call(`${api}/${a.id}`, "PATCH", { status: "tamamlandi" }, a.balanceTl > 0 ? `Kalan bakiye ${TL(a.balanceTl)} tahsil edilmiş sayılıp kasaya yazılacak. Onaylıyor musunuz?` : undefined)}>Tamamlandı</button>
            <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => call(`${api}/${a.id}`, "PATCH", { status: "gelmedi" })}>Gelmedi</button>
            <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => setMoving((m) => !m)}>{moving ? "Taşımayı kapat" : "Taşı"}</button>
            <button type="button" className="btn btn--ghost btn--sm ap-danger" disabled={busy} onClick={() => call(`${api}/${a.id}`, "DELETE", {}, a.paidTl > 0 ? `Bu randevuda ${TL(a.paidTl)} ödeme var. İptal ederseniz iadeyi kasaya gider olarak ayrıca girmeniz gerekir. İptal edilsin mi?` : "Bu randevu iptal edilsin mi? Saat yeniden boşalır.")}>İptal et</button>
          </div>
        )}
      </div>
    </Modal>
  );
}

function NewAppointment(p: Props & { api: string; date: string; time?: string; onClose: () => void; onCreated: (date: string) => void }) {
  const [mode, setMode] = useState<"kayitli" | "yeni">(p.initialPhone || p.customers.length === 0 ? "yeni" : "kayitli");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<{ phone: string; name: string } | null>(null);
  const [name, setName] = useState(p.initialName ?? "");
  const [phone, setPhone] = useState(p.initialPhone ?? "");
  const [email, setEmail] = useState("");
  const [serviceId, setServiceId] = useState(p.services[0]?.id ?? "");
  const [staffId, setStaffId] = useState("");
  const [date, setDate] = useState(p.date);
  const svc = p.services.find((s) => s.id === serviceId);
  const times = timesFor(p.dayHours[weekday(date)], svc?.durationMin);
  const [time, setTime] = useState(p.time ?? times[0] ?? "");
  const [items, setItems] = useState<Array<{ productId: string; qty: number }>>([]);
  const [pay, setPay] = useState("");
  const [method, setMethod] = useState("nakit");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (!times.includes(time)) setTime(times[0] ?? ""); }, [date, serviceId]); // eslint-disable-line react-hooks/exhaustive-deps

  const matches = useMemo(() => {
    const n = search.trim().toLocaleLowerCase("tr-TR");
    const d = search.replace(/\D/g, "");
    const list = n ? p.customers.filter((c) => c.name.toLocaleLowerCase("tr-TR").includes(n) || (d.length >= 3 && c.phone.includes(d))) : p.customers;
    return list.slice(0, 8);
  }, [search, p.customers]);
  const productTotal = items.reduce((s, it) => s + (p.products?.find((x) => x.id === it.productId)?.priceTl ?? 0) * it.qty, 0);
  const total = (svc?.priceTl ?? 0) + productTotal;
  const paid = Number(pay.replace(",", ".")) || 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const customer = mode === "kayitli" ? picked : { name, phone };
    if (!customer) { setError("Bir müşteri seçin ya da yeni müşteri oluşturun."); return; }
    if (paid > total) { setError("Ödeme tutarı toplamı aşamaz."); return; }
    setBusy(true); setError(null);
    const res = await fetch(p.api, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        serviceId, staffId: staffId || null, date, time,
        customerName: customer.name, customerPhone: customer.phone,
        items: items.filter((i) => i.productId), note,
        payment: paid > 0 ? { amountTl: paid, method } : null,
        customerEmail: mode === "yeni" ? email : "",
        saveCustomer: mode === "yeni",
      }),
    });
    setBusy(false);
    if (res.ok) p.onCreated(date); else setError(await readError(res));
  }

  if (p.services.length === 0) {
    return <Modal title="Yeni randevu" onClose={p.onClose}><p className="ap-note">Randevu eklemek için önce bir hizmet tanımlayın.</p><Link className="btn btn--primary btn--sm" href={`/panel/${p.tenantId}/hizmetler`}>Hizmetlere git</Link></Modal>;
  }

  const end = svc && time ? (() => { const [h, m] = time.split(":").map(Number); const e = h * 60 + m + svc.durationMin; return `${String(Math.floor(e / 60) % 24).padStart(2, "0")}:${String(e % 60).padStart(2, "0")}`; })() : "";
  return (
    <Drawer onClose={p.onClose} eyebrow="Takvim kaydı" subtitle={F_LONG.format(noon(date))} title="Yeni randevu oluştur" desc="Hizmet, müşteri ve zaman bilgilerini belirleyin.">
      <form className="dr-form" onSubmit={submit} id="new-appt">
        <section className="dr-sec">
          <h3 className="dr-sec__title"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9l9-6 9 6v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM9 21v-7h6v7" /></svg>Hizmet seçimi<Link className="dr-sec__link" href={`/panel/${p.tenantId}/hizmetler`}>+ Yeni hizmet tanımla</Link></h3>
          <div className="dr-options" role="radiogroup" aria-label="Hizmet">
            {p.services.map((x) => (
              <label key={x.id} className={`dr-opt${serviceId === x.id ? " is-on" : ""}`}>
                <input type="radio" name="service" value={x.id} checked={serviceId === x.id} onChange={() => setServiceId(x.id)} />
                <span className="dr-opt__check" aria-hidden="true" />
                <span className="dr-opt__text"><strong>{x.name}</strong><small>{x.durationMin >= 60 ? `${+(x.durationMin / 60).toFixed(1)} saat` : `${x.durationMin} dk`} · {x.priceTl > 0 ? TL(x.priceTl) : "Ücretsiz"}</small></span>
              </label>
            ))}
          </div>
        </section>

        <section className="dr-sec">
          <h3 className="dr-sec__title"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" /></svg>Müşteri bilgileri<button type="button" className="dr-badge" onClick={() => setMode(mode === "yeni" ? "kayitli" : "yeni")} disabled={mode === "yeni" && p.customers.length === 0}>{mode === "yeni" ? "Kayıtlı müşteri seç" : "+ Yeni müşteri ekle"}</button></h3>
          {mode === "kayitli" ? (
            picked ? (
              <div className="ap-picked">
                <span><strong>{picked.name}</strong><span>+{picked.phone}</span></span>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setPicked(null)}>Değiştir</button>
              </div>
            ) : (
              <div className="ap-combo">
                <input className="ap-input" type="search" placeholder="Ad veya telefonla ara…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Müşteri ara" />
                <ul className="ap-combo__list">
                  {matches.map((c) => (
                    <li key={c.phone}><button type="button" onClick={() => setPicked(c)}><strong>{c.name || "İsimsiz"}</strong><span>+{c.phone}</span></button></li>
                  ))}
                  {matches.length === 0 && <li className="ap-combo__none">Eşleşen müşteri yok. <button type="button" className="ap-link" onClick={() => { setMode("yeni"); setName(search.replace(/\d/g, "").trim()); }}>Yeni müşteri oluştur</button></li>}
                </ul>
              </div>
            )
          ) : (
            <div className="dr-grid">
              <label className="ap-field dr-wide">Ad soyad<input className="ap-input" required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
              <label className="ap-field">Telefon<input className="ap-input" type="tel" required placeholder="05XX XXX XX XX" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
              <label className="ap-field">E-posta (isteğe bağlı)<input className="ap-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            </div>
          )}
          <label className="ap-field">Not<textarea className="ap-input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Örn. gün batımında dış çekim, alerji, özel istek" /></label>
        </section>

        <section className="dr-sec">
          <h3 className="dr-sec__title"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2" /></svg>Tarih ve saat</h3>
          <div className="dr-grid dr-grid--3">
            <label className="ap-field">Tarih<input className="ap-input" type="date" min={p.today} required value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label className="ap-field">Başlangıç
              <select className="ap-input" value={time} onChange={(e) => setTime(e.target.value)} required disabled={!times.length}>
                {times.length ? times.map((t) => <option key={t} value={t}>{t}</option>) : <option value="">Kapalı gün</option>}
              </select>
            </label>
            <label className="ap-field">Bitiş ({svc ? (svc.durationMin >= 60 ? `${+(svc.durationMin / 60).toFixed(1)} saat` : `${svc.durationMin} dk`) : "—"})<input className="ap-input" value={end || "—"} readOnly disabled /></label>
          </div>
        </section>

        {!p.ownStaffOnly && p.staff.length > 0 && (
          <section className="dr-sec">
            <h3 className="dr-sec__title"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM20 19v-1a4 4 0 0 0-3-3.9" /></svg>Görevli personel<span className="dr-sec__meta">{staffId ? "1 kişi atandı" : "Uygun kişi otomatik seçilir"}</span></h3>
            <div className="dr-chips" role="radiogroup" aria-label="Personel">
              <label className={`dr-chip${staffId === "" ? " is-on" : ""}`}><input type="radio" name="staff" checked={staffId === ""} onChange={() => setStaffId("")} />Fark etmez</label>
              {p.staff.map((x) => (
                <label key={x.id} className={`dr-chip${staffId === x.id ? " is-on" : ""}`}>
                  <input type="radio" name="staff" checked={staffId === x.id} onChange={() => setStaffId(x.id)} />
                  <span className="dr-chip__av" aria-hidden="true">{x.name.split(" ").map((w) => w[0]).join("").slice(0, 2).toLocaleUpperCase("tr-TR")}</span>{x.name}
                </label>
              ))}
            </div>
          </section>
        )}

        {p.products && (
          <section className="dr-sec">
            <h3 className="dr-sec__title"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2" /></svg>Ürünler</h3>
            {p.products.length === 0 ? (
              <p className="ap-note">Henüz ürün yok. <Link href={`/panel/${p.tenantId}/hizmetler`}>Ürün ekleyin</Link>.</p>
            ) : (
              <>
                {items.map((it, k) => (
                  <div key={k} className="ap-item">
                    <select className="ap-input" value={it.productId} onChange={(e) => setItems(items.map((x, j) => (j === k ? { ...x, productId: e.target.value } : x)))} aria-label="Ürün">
                      {p.products!.map((pr) => <option key={pr.id} value={pr.id}>{pr.name} · {TL(pr.priceTl)}</option>)}
                    </select>
                    <input className="ap-input ap-input--qty" type="number" min={1} max={99} value={it.qty} onChange={(e) => setItems(items.map((x, j) => (j === k ? { ...x, qty: Math.max(1, Math.min(99, Number(e.target.value) || 1)) } : x)))} aria-label="Adet" />
                    <button type="button" className="ap-icon-btn" onClick={() => setItems(items.filter((_, j) => j !== k))} aria-label="Ürünü kaldır"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
                  </div>
                ))}
                <button type="button" className="btn btn--ghost btn--sm dr-add" onClick={() => setItems([...items, { productId: p.products![0].id, qty: 1 }])}>+ Ürün ekle</button>
              </>
            )}
          </section>
        )}

        <section className="dr-sec">
          <h3 className="dr-sec__title"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18" /></svg>Ödeme</h3>
          <div className="dr-grid">
            <label className="ap-field">Alınan ödeme (isteğe bağlı)<input className="ap-input" inputMode="decimal" placeholder="0" value={pay} onChange={(e) => setPay(e.target.value)} /></label>
            <label className="ap-field">Yöntem
              <select className="ap-input" value={method} onChange={(e) => setMethod(e.target.value)}>
                {Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          </div>
          <div className="ap-bill">
            <div className="ap-bill__row"><span>Hizmet</span><span>{TL(svc?.priceTl ?? 0)}</span></div>
            {productTotal > 0 && <div className="ap-bill__row"><span>Ürünler</span><span>{TL(productTotal)}</span></div>}
            <div className="ap-bill__row ap-bill__row--total"><span>Toplam</span><span>{TL(total)}</span></div>
            {paid > 0 && <div className="ap-bill__row ap-bill__row--muted"><span>Alınan ödeme</span><span>−{TL(paid)}</span></div>}
            <div className="ap-bill__row ap-bill__row--balance"><span>Kalan bakiye</span><span>{TL(Math.max(0, total - paid))}</span></div>
          </div>
        </section>
        {error && <p role="alert" className="ap-error">{error}</p>}
      </form>
      <footer className="dr-foot">
        <span className="dr-foot__sum">{svc ? `${svc.name} · ${time || "—"}` : ""}</span>
        <button type="button" className="btn btn--ghost" onClick={p.onClose}>İptal</button>
        <button type="submit" form="new-appt" className="btn btn--primary" disabled={busy || !time}>{busy ? "Kaydediliyor…" : "Randevuyu oluştur"}</button>
      </footer>
    </Drawer>
  );
}
