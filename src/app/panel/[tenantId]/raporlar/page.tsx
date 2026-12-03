import { listStaff } from "@/lib/workspace";
import { StaffAvatar } from "@/components/staff-avatar";
import { maskPhone, permsFor } from "@/lib/staff-perms";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { getModules } from "@/lib/modules";
import { DONEMLER, getReport, parsePeriod, type Report } from "@/lib/reports";
import { isSectorKey, SECTORS } from "@/lib/sectors";
import { PanelShell } from "@/components/panel-shell";
import { PrintReport } from "./PrintReport";
import { ImportPanel } from "./ImportPanel";
import { ComparePanel } from "./ComparePanel";
import { getComparison } from "@/lib/period-compare";

export const dynamic = "force-dynamic";

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);
const D = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" });
const HM = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const pct = (x: number) => `%${Math.round(x * 100)}`;
const day = (s: string) => D.format(new Date(`${s}T12:00:00+03:00`));

function change(cur: number, prev: number): { text: string; tone: "up" | "down" | "flat" } {
  if (prev <= 0) return { text: cur > 0 ? "önceki dönemde kayıt yok" : "değişim yok", tone: "flat" };
  const c = Math.round(((cur - prev) / prev) * 100);
  return { text: `%${Math.abs(c)} önceki döneme göre`, tone: c > 0 ? "up" : c < 0 ? "down" : "flat" };
}

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rp-kpi">
      <span className="rp-kpi__label">{label}</span>
      <strong className="rp-kpi__value">{value}</strong>
      {note && <span className="rp-kpi__note">{note}</span>}
    </div>
  );
}

// Dönemin gelir ve gideri: gruplanmış çubuklar, ortak eksen; üzerine gelince değerler.
function Chart({ r }: { r: Report }) {
  const s = r.series;
  if (s.length < 2) return null;
  const max = Math.max(1, ...s.flatMap((x) => [x.income, x.expense]));
  const labelEvery = Math.ceil(s.length / 12);
  const weekly = r.period.days > 62;
  return (
    <figure className="db-chart rp-chart" aria-label={`${weekly ? "Haftalık" : "Günlük"} gelir ve gider`}>
      <div className="db-legend">
        <span><i className="db-sw db-sw--in" />Gelir</span>
        <span><i className="db-sw db-sw--out" />Gider</span>
        <span className="rp-chart__unit">{weekly ? "Haftalık" : "Günlük"}</span>
      </div>
      <div className="rp-bars" style={{ gridTemplateColumns: `repeat(${s.length}, minmax(0, 1fr))` }}>
        {s.map((x, i) => (
          <div key={x.key} className="db-col" tabIndex={0}>
            <div className="db-col__plot">
              <span className="db-bar db-bar--in" style={{ height: `${(x.income / max) * 100}%` }} />
              <span className="db-bar db-bar--out" style={{ height: `${(x.expense / max) * 100}%` }} />
            </div>
            <span className={`db-col__label${i % (labelEvery * 2) ? " is-alt" : ""}`}>{i % labelEvery === 0 ? <><span className="lbl-long">{x.label}</span><span className="lbl-short">{weekly ? x.label : x.label.split(" ")[0]}</span></> : " "}</span>
            <span className="db-tip" role="tooltip">
              <strong>{weekly ? `${x.label} haftası` : x.label}</strong>
              <span><i className="db-sw db-sw--in" />Gelir {TL(x.income)}</span>
              <span><i className="db-sw db-sw--out" />Gider {TL(x.expense)}</span>
              <span>Net {TL(x.income - x.expense)}</span>
            </span>
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>{weekly ? "Haftalık" : "Günlük"} gelir ve gider</caption>
        <thead><tr><th>Tarih</th><th>Gelir</th><th>Gider</th></tr></thead>
        <tbody>{s.map((x) => <tr key={x.key}><td>{x.label}</td><td>{TL(x.income)}</td><td>{TL(x.expense)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

// Raporlar: gelir/gider, randevu, personel ve müşteri analizi; Excel indirme ve içe aktarma. Yalnızca sahip.
export default async function ReportsPage({ params, searchParams }: { params: Promise<{ tenantId: string }>; searchParams: Promise<{ donem?: string; bas?: string; bit?: string }> }) {
  const { tenantId } = await params;
  const sp = await searchParams;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/raporlar`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (!role) notFound();
  const perms = await permsFor(db, tenantId, user.id, role);
  if (!perms.finance) notFound();
  const tenant = await getTenant(db, tenantId);
  if (!tenant) notFound();
  const modules = await getModules(db, tenantId);
  if (!modules.stats) notFound();
  let period;
  try { period = parsePeriod(sp.donem, sp.bas, sp.bit); } catch { period = parsePeriod("ay", null, null); }
  const r = await getReport(db, tenantId, period);
  const cmp = await getComparison(db, tenantId, period, tenant.sector === "dugun-salonu" && Boolean(modules.venue_calendar));
  const staffById = new Map((await listStaff(db, tenantId)).map((x) => [x.id, x]));
  const m = r.money, a = r.appts, c = r.customers;
  const ch = change(m.income, m.prevIncome);
  const base = `/panel/${tenantId}/raporlar`;
  const q = new URLSearchParams({ donem: period.donem, ...(period.donem === "ozel" ? { bas: period.from, bit: period.lastDay } : {}) }).toString();
  const sector = tenant.sector && isSectorKey(tenant.sector) ? tenant.sector : null;
  const gelir = r.categories.filter((x) => x.kind === "gelir");
  const gider = r.categories.filter((x) => x.kind === "gider");

  return (
    <PanelShell tenantId={tenantId} tenantName={tenant.name} sectorLabel={sector ? SECTORS[sector].label : null} current="raporlar"
      publicHref={sector ? `/randevu/${sector}/${tenantId}` : null} role={role} modules={modules} title="Raporlar" hideTitle>
      <div className="rp">
        <div className="rp-top ap-head">
          <div className="ap-head__text">
            <p className="ap-eyebrow"><span className="cr-tag">Raporlar &amp; Analitik</span><i aria-hidden="true" />{period.days === 1 ? day(period.from) : `${day(period.from)} – ${day(period.lastDay)}`}</p>
            <h1 className="ap-title">Raporlar ve Analitik</h1>
            <p className="rp-sub">Gelir, randevu, personel ve müşteri analizleriniz.</p>
          </div>
          <div className="rp-actions ap-head__actions">
            {!perms.hidePhones && <a className="btn btn--ghost btn--sm" href={`/api/tenants/${tenantId}/reports/export?${q}`} download>Excel indir</a>}
            <PrintReport />
          </div>
        </div>

        <div className="rp-periods">
          <nav className="ap-tabs" aria-label="Dönem">
            {DONEMLER.filter((x) => x.key !== "ozel").map((x) => (
              <Link key={x.key} className="ap-tab" aria-selected={period.donem === x.key} href={`${base}?donem=${x.key}`}>{x.label}</Link>
            ))}
          </nav>
          <form className="rp-custom" action={base}>
            <input type="hidden" name="donem" value="ozel" />
            <label className="ap-field">Başlangıç<input className="ap-input" type="date" name="bas" defaultValue={period.from} required /></label>
            <label className="ap-field">Bitiş<input className="ap-input" type="date" name="bit" defaultValue={period.lastDay} required /></label>
            <button type="submit" className={`btn btn--sm ${period.donem === "ozel" ? "btn--primary" : "btn--ghost"}`}>Özel aralık</button>
          </form>
          <span className="rp-stamp">Son güncelleme: {HM.format(new Date())}</span>
        </div>

        <section className="rp-hero">
          <div className="rp-hero__main">
            <span className="rp-hero__label">Toplam gelir</span>
            <strong className="rp-hero__value">{TL(m.income)}</strong>
            <span className={`rp-delta rp-delta--${ch.tone}`}>{ch.tone === "up" ? "↑ " : ch.tone === "down" ? "↓ " : ""}{ch.text}</span>
            <span className="rp-hero__range">{period.days === 1 ? day(period.from) : `${day(period.from)} – ${day(period.lastDay)}`}</span>
          </div>
          <dl className="rp-hero__stats">
            <div><dt>Günlük ortalama</dt><dd>{TL(m.dailyAvg)}</dd></div>
            <div><dt>Tamamlanan randevu</dt><dd>{a.completed}</dd></div>
            <div><dt>Gelir olan gün</dt><dd>{m.activeDays}</dd></div>
            <div><dt>Kaçan gelir</dt><dd>{TL(a.missedValue)}</dd></div>
          </dl>
        </section>

        <section className="rp-kpis" aria-label="Göstergeler">
          <Kpi label="Hizmet geliri" value={TL(m.serviceIncome)} note="Randevu ödemeleri ve tamamlanan randevular" />
          <Kpi label="Satış geliri" value={TL(m.saleIncome)} note="Randevu dışı ürün ve hizmet satışları" />
          <Kpi label="Diğer gelir" value={TL(m.otherIncome)} note="Kasaya elle girilen gelirler" />
          <Kpi label="Toplam gider" value={TL(m.expense)} note={m.prevExpense > 0 ? `Önceki dönem ${TL(m.prevExpense)}` : undefined} />
          <Kpi label="Net" value={TL(m.net)} note="Gelir − gider" />
          <Kpi label="Ort. randevu değeri" value={TL(a.avgValue)} note="Tamamlanan randevu başına" />
          <Kpi label="Randevu" value={String(a.total)} note={`${a.completed} tamamlandı · ${a.upcoming} bekliyor · ${a.cancelled} iptal`} />
          <Kpi label="Gelmeme oranı" value={pct(a.noShowRate)} note={`${a.noShow} müşteri gelmedi`} />
          <Kpi label="Açık bakiye" value={TL(c.openBalance)} note="Bugün itibarıyla tahsil edilecek" />
        </section>

        <div className="rp-pair">
        <section className="rp-card">
          <h2>Gelir ve gider akışı</h2>
          {r.series.length >= 2 && (m.income > 0 || m.expense > 0) ? <Chart r={r} /> : <p className="ca-muted">Bu dönemde grafik için yeterli hareket yok.</p>}
        </section>
        <section className="rp-card">
          <h2>Hizmet dağılımı</h2>
          <p className="ca-muted">Tamamlanan randevuların değerine göre hizmet payları</p>
          {(() => {
            const total = r.services.reduce((a, x) => a + x.value, 0);
            const list = r.services.filter((x) => x.value > 0).slice(0, 6);
            if (!total) return <p className="ca-muted">Bu dönemde tamamlanan randevu yok.</p>;
            const best = list[0];
            return (
              <>
                <ul className="rp-share">
                  {list.map((x) => (
                    <li key={x.name}>
                      <span className="rp-share__row"><span>{x.name}</span><b>{TL(x.value)} · %{Math.round((x.value / total) * 100)}</b></span>
                      <span className="cr-bar" aria-hidden="true"><i style={{ width: `${(x.value / total) * 100}%` }} /></span>
                    </li>
                  ))}
                </ul>
                <p className="rp-note">En çok ciro getiren hizmet: <b>{best.name}</b> ({best.completed} tamamlanan randevu)</p>
              </>
            );
          })()}
        </section>
        </div>

        <ComparePanel c={cmp} />

        <section className="rp-card">
          <h2>Gelir ve gider kalemleri</h2>
          <div className="rp-two">
            <div>
              <h3 className="rp-dot is-in">Gelir kalemleri <small>{gelir.length} kalem</small></h3>
              {gelir.length ? (
                <table className="rp-table rp-table--items"><thead><tr><th>Kategori</th><th>Adet</th><th>Tutar</th></tr></thead>
                  <tbody>{gelir.map((x) => <tr key={x.category}><td>{x.category}</td><td>{x.count}</td><td>{TL(x.total)}</td></tr>)}</tbody></table>
              ) : <p className="ca-muted">Bu dönemde gelir yok.</p>}
            </div>
            <div>
              <h3 className="rp-dot is-out">Gider kalemleri <small>{gider.length} kalem</small></h3>
              {gider.length ? (
                <table className="rp-table rp-table--items is-out"><thead><tr><th>Kategori</th><th>Adet</th><th>Tutar</th></tr></thead>
                  <tbody>{gider.map((x) => <tr key={x.category}><td>{x.category}</td><td>{x.count}</td><td>{TL(x.total)}</td></tr>)}</tbody></table>
              ) : <p className="ca-muted">Bu dönemde gider yok.</p>}
            </div>
          </div>
        </section>

        <section className="rp-card">
          <h2>Randevular</h2>
          <div className="rp-strip">
            <div><span>Toplam</span><strong>{a.total}</strong></div>
            <div><span>Tamamlandı</span><strong>{a.completed}</strong></div>
            <div><span>Bekliyor</span><strong>{a.upcoming}</strong></div>
            <div><span>Gelmedi</span><strong>{a.noShow}</strong></div>
            <div><span>İptal</span><strong>{a.cancelled}</strong></div>
            <div><span>Tamamlanan değer</span><strong>{TL(a.completedValue)}</strong></div>
          </div>
          <h3>Hizmetler</h3>
          {r.services.length ? (
            <table className="rp-table"><thead><tr><th>Hizmet</th><th>Randevu</th><th>Tamamlanan</th><th>Değer</th></tr></thead>
              <tbody>{r.services.map((x) => <tr key={x.name}><td>{x.name}</td><td>{x.count}</td><td>{x.completed}</td><td>{TL(x.value)}</td></tr>)}</tbody></table>
          ) : <p className="ca-muted">Bu dönemde randevu yok.</p>}
        </section>

        <section className="rp-card">
          <h2>Ekip verimlilik analizi</h2>
          <p className="ca-muted">Randevu sayıları, tamamlanma oranı ve kasaya giren gelir</p>
          {r.staff.length ? (
            <div className="rp-team">
              {r.staff.map((x) => (
                <article key={x.id ?? "none"} className="rp-member">
                  <StaffAvatar name={x.name} photo={x.id ? staffById.get(x.id)?.photo : null} color={x.id ? staffById.get(x.id)?.color : null} online={x.id ? staffById.get(x.id)?.online : false} size={44} />
                  <span className="rp-member__pct" data-zero={x.total && x.completed ? undefined : ""}>{x.total ? `%${Math.round((x.completed / x.total) * 100)}` : "—"}</span>
                  <span className="rp-member__who"><strong>{x.name}</strong><small>{x.total} randevu · {x.total ? `%${Math.round((x.completed / x.total) * 100)} tamamlandı` : "randevu yok"}{x.noShow ? ` · ${x.noShow} gelmedi` : ""}</small></span>
                  <span className="rp-member__num"><small>Randevu değeri</small><b>{TL(x.value)}</b></span>
                  <span className="rp-member__num"><small>Kasaya giren</small><b className="ks-in">{TL(x.income)}</b></span>
                </article>
              ))}
            </div>
          ) : <p className="ca-muted">Personel kaydı yok.</p>}
        </section>

        <section className="rp-card">
          <h2>Müşteriler</h2>
          <div className="rp-strip">
            <div><span>Aktif müşteri</span><strong>{c.active}</strong></div>
            <div><span>Yeni müşteri</span><strong>{c.newCount}</strong></div>
            <div><span>Geri gelen</span><strong>{c.returning}</strong></div>
            <div><span>Açık bakiye</span><strong>{TL(c.openBalance)}</strong></div>
          </div>
          <h3>En çok ödeme yapan müşteriler</h3>
          {c.top.length ? (
            <table className="rp-table rp-table--top"><thead><tr><th>Müşteri</th><th>Telefon</th><th>Randevu</th><th>Ödeme</th></tr></thead>
              <tbody>{c.top.map((x) => <tr key={x.phone}><td>{x.name || "İsimsiz"}</td><td>{perms.hidePhones ? maskPhone(x.phone) : `+${x.phone}`}</td><td>{x.visits}</td><td>{TL(x.paid)}</td></tr>)}</tbody></table>
          ) : <p className="ca-muted">Bu dönemde müşteri hareketi yok.</p>}
        </section>

        {perms.owner && <ImportPanel tenantId={tenantId} />}
      </div>
    </PanelShell>
  );
}
