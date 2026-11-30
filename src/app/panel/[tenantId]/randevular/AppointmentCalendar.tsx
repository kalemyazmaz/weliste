"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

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
  staff: Array<{ id: string; name: string }>;
  products: Array<{ id: string; name: string; priceTl: number }> | null;
  customers: Array<{ phone: string; name: string }>;
  dayHours: Array<{ open: number; close: number } | null>;
  ownStaffOnly: boolean;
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

export function AppointmentCalendar(p: Props) {
  const router = useRouter();
  const base = `/panel/${p.tenantId}/randevular`;
  const api = `/api/tenants/${p.tenantId}/appointments`;
  const [q, setQ] = useState("");
  const [staffFilter, setStaffFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | Status>("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState<{ date: string; time?: string } | null>(p.initialPhone || p.initialName ? { date: p.day } : null);

  const shown = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase("tr-TR");
    const digits = q.replace(/\D/g, "");
    return p.items.filter((a) =>
      (!staffFilter || a.staffId === staffFilter) &&
      (!statusFilter || a.status === statusFilter) &&
      (!needle || a.customerName.toLocaleLowerCase("tr-TR").includes(needle) || a.serviceName.toLocaleLowerCase("tr-TR").includes(needle) || (digits.length >= 3 && a.customerPhone.includes(digits))));
  }, [p.items, q, staffFilter, statusFilter]);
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
  const open = p.items.find((a) => a.id === openId) ?? null;
  const newAt = (date: string, time?: string) => setCreating({ date: date < p.today ? p.today : date, time });

  return (
    <div className="ap">
      <div className="ap-bar">
        <div className="ap-bar__nav">
          <Link className="ap-btn" href={href(p.view, p.today)}>Bugün</Link>
          <div className="ap-seg">
            <Link className="ap-icon-btn" href={href(p.view, prev)} aria-label="Önceki">‹</Link>
            <Link className="ap-icon-btn" href={href(p.view, next)} aria-label="Sonraki">›</Link>
          </div>
          <strong className="ap-bar__title">{title}</strong>
        </div>
        <div className="ap-bar__right">
          <div className="ap-tabs" role="tablist" aria-label="Görünüm">
            {(["gun", "hafta", "ay", "liste"] as View[]).map((v) => (
              <Link key={v} role="tab" aria-selected={p.view === v} className="ap-tab" href={href(v, p.day)}>{{ gun: "Gün", hafta: "Hafta", ay: "Ay", liste: "Liste" }[v]}</Link>
            ))}
          </div>
          <button type="button" className="btn btn--primary btn--sm" onClick={() => newAt(p.view === "gun" ? p.day : p.today)}>+ Yeni randevu</button>
        </div>
      </div>

      <div className="ap-filters">
        <input className="ap-input" type="search" placeholder="Ad, hizmet veya telefon ara…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Randevu ara" />
        {!p.ownStaffOnly && p.staff.length > 0 && (
          <select className="ap-input" value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)} aria-label="Personel">
            <option value="">Tüm personel</option>
            {p.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <select className="ap-input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "" | Status)} aria-label="Durum">
          <option value="">Tüm durumlar</option>
          {(Object.keys(STATUS) as Status[]).map((s) => <option key={s} value={s}>{STATUS[s]}</option>)}
        </select>
        <p className="ap-sum"><strong>{totals.count}</strong> randevu · <strong>{TL(totals.total)}</strong> tutar{totals.balance > 0 && <> · <strong>{TL(totals.balance)}</strong> kalan bakiye</>}</p>
      </div>

      {p.view === "gun" && <DayView appts={byDay.get(p.day) ?? []} hours={p.dayHours[weekday(p.day)]} onOpen={setOpenId} onNew={(t) => newAt(p.day, t)} past={p.day < p.today} />}
      {p.view === "hafta" && <WeekView from={p.rangeFrom} today={p.today} byDay={byDay} onOpen={setOpenId} onNew={(d) => newAt(d)} dayHref={(d) => href("gun", d)} />}
      {p.view === "ay" && <MonthView from={p.rangeFrom} month={p.day.slice(0, 7)} today={p.today} byDay={byDay} dayHref={(d) => href("gun", d)} onOpen={setOpenId} />}
      {p.view === "liste" && <ListView from={p.rangeFrom} to={p.rangeTo} byDay={byDay} onOpen={setOpenId} />}

      <ul className="ap-legend" aria-label="Durum renkleri">
        {(Object.keys(STATUS) as Status[]).map((s) => <li key={s}><i className={`ap-dot ap-dot--${s}`} />{STATUS[s]}</li>)}
      </ul>

      <button type="button" className="ap-fab" onClick={() => newAt(p.view === "gun" ? p.day : p.today)} aria-label="Yeni randevu">+</button>

      {open && <Detail a={open} api={api} hours={p.dayHours} today={p.today} onClose={() => setOpenId(null)} onDone={() => router.refresh()} />}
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
    <button type="button" className={`ap-card ap-card--${a.status}${compact ? " ap-card--compact" : ""}`} onClick={() => onOpen(a.id)}>
      <span className="ap-card__time">{CLOCK.format(new Date(a.startsAt))}</span>
      <span className="ap-card__name">{a.customerName}</span>
      {!compact && <span className="ap-card__meta">{[a.serviceName, a.staffName].filter(Boolean).join(" · ")}</span>}
    </button>
  );
}

function Row({ a, onOpen }: { a: CalAppt; onOpen: (id: string) => void }) {
  return (
    <li>
      <button type="button" className={`ap-row ap-row--${a.status}`} onClick={() => onOpen(a.id)}>
        <span className="ap-row__time"><strong>{CLOCK.format(new Date(a.startsAt))}</strong><span>{minutes(a)} dk</span></span>
        <span className="ap-row__body">
          <strong>{a.customerName}</strong>
          <span>{[a.serviceName, a.staffName, a.items.length ? `${a.items.reduce((s, i) => s + i.qty, 0)} ürün` : null].filter(Boolean).join(" · ")}</span>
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

function Detail({ a, api, hours, today, onClose, onDone }: { a: CalAppt; api: string; hours: Props["dayHours"]; today: string; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pay, setPay] = useState(a.balanceTl > 0 ? String(a.balanceTl) : "");
  const [method, setMethod] = useState("nakit");
  const [moving, setMoving] = useState(false);
  const [mDate, setMDate] = useState(dayOf(a.startsAt) < today ? today : dayOf(a.startsAt));
  const [mTime, setMTime] = useState(CLOCK.format(new Date(a.startsAt)));
  const editable = a.status === "onaylandi";
  const wa = waHref(a.customerPhone);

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
          <dt>Telefon</dt><dd><a href={`tel:+${a.customerPhone}`}>+{a.customerPhone}</a>{wa && <> · <a href={wa} target="_blank" rel="noopener noreferrer">WhatsApp</a></>}</dd>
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

  return (
    <Modal title="Yeni randevu" onClose={p.onClose} wide>
      <form className="ap-form" onSubmit={submit}>
        <fieldset className="ap-fs">
          <legend>Müşteri</legend>
          <div className="ap-tabs ap-tabs--inline" role="tablist">
            <button type="button" role="tab" aria-selected={mode === "kayitli"} className="ap-tab" onClick={() => setMode("kayitli")} disabled={p.customers.length === 0}>Kayıtlı müşteri</button>
            <button type="button" role="tab" aria-selected={mode === "yeni"} className="ap-tab" onClick={() => setMode("yeni")}>Yeni müşteri</button>
          </div>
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
            <div className="ap-grid3">
              <label className="ap-field">Ad soyad<input className="ap-input" required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
              <label className="ap-field">Telefon<input className="ap-input" type="tel" required placeholder="05XX XXX XX XX" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
              <label className="ap-field">E-posta (isteğe bağlı)<input className="ap-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            </div>
          )}
        </fieldset>

        <fieldset className="ap-fs">
          <legend>Hizmet ve zaman</legend>
          <div className="ap-grid4">
            <label className="ap-field">Hizmet
              <select className="ap-input" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
                {p.services.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.durationMin} dk · {TL(s.priceTl)}</option>)}
              </select>
            </label>
            {!p.ownStaffOnly && (
              <label className="ap-field">Personel
                <select className="ap-input" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                  <option value="">Fark etmez</option>
                  {p.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            )}
            <label className="ap-field">Tarih<input className="ap-input" type="date" min={p.today} required value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label className="ap-field">Saat
              <select className="ap-input" value={time} onChange={(e) => setTime(e.target.value)} required disabled={!times.length}>
                {times.length ? times.map((t) => <option key={t} value={t}>{t}</option>) : <option value="">Kapalı gün</option>}
              </select>
            </label>
          </div>
        </fieldset>

        {p.products && (
          <fieldset className="ap-fs">
            <legend>Ürünler</legend>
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
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setItems([...items, { productId: p.products![0].id, qty: 1 }])}>+ Ürün ekle</button>
              </>
            )}
          </fieldset>
        )}

        <fieldset className="ap-fs">
          <legend>Ödeme ve not</legend>
          <div className="ap-grid3">
            <label className="ap-field">Alınan ödeme (isteğe bağlı)<input className="ap-input" inputMode="decimal" placeholder="0" value={pay} onChange={(e) => setPay(e.target.value)} /></label>
            <label className="ap-field">Yöntem
              <select className="ap-input" value={method} onChange={(e) => setMethod(e.target.value)}>
                {Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="ap-field">Not<input className="ap-input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Örn. uzun saç, alerji" /></label>
          </div>
        </fieldset>

        <div className="ap-bill">
          <div className="ap-bill__row"><span>Hizmet</span><span>{TL(svc?.priceTl ?? 0)}</span></div>
          {productTotal > 0 && <div className="ap-bill__row"><span>Ürünler</span><span>{TL(productTotal)}</span></div>}
          <div className="ap-bill__row ap-bill__row--total"><span>Toplam</span><span>{TL(total)}</span></div>
          {paid > 0 && <div className="ap-bill__row ap-bill__row--muted"><span>Alınan ödeme</span><span>−{TL(paid)}</span></div>}
          <div className="ap-bill__row ap-bill__row--balance"><span>Kalan bakiye</span><span>{TL(Math.max(0, total - paid))}</span></div>
        </div>

        {error && <p role="alert" className="ap-error">{error}</p>}
        <div className="ap-actions">
          <button type="submit" className="btn btn--primary" disabled={busy || !time}>{busy ? "Kaydediliyor…" : "Randevuyu oluştur"}</button>
          <button type="button" className="btn btn--ghost" onClick={p.onClose}>Vazgeç</button>
        </div>
      </form>
    </Modal>
  );
}
