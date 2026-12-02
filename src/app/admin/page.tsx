import Link from "next/link";
import { getDb } from "@/lib/db";
import { platformReport, listAdminTenants, APPROVAL_LABEL } from "@/lib/admin-platform";
import { listAdminAudit } from "@/lib/admin-audit";
import { listAllTickets, TICKET_STATUS } from "@/lib/support";
import { SECTORS, type SectorKey } from "@/lib/sectors";
import { AuditList } from "./AuditList";
import { DAY, NUM, TL } from "./fmt";

export const dynamic = "force-dynamic";

// Genel bakış: platform istatistikleri, onay bekleyen firmalar, açık destek talepleri, son yönetici işlemleri.
export default async function AdminHome() {
  const db = getDb();
  const [rep, tenants, tickets, audit] = await Promise.all([platformReport(db, 6), listAdminTenants(db), listAllTickets(db, "open"), listAdminAudit(db, { limit: 8 })]);
  const t = rep.totals;
  const pending = tenants.filter((x) => x.approvalStatus === "pending").slice(0, 6);
  const kpis: Array<{ label: string; value: string; sub?: string; href?: string; alert?: boolean }> = [
    { label: "İşletme", value: NUM(t.tenants), sub: `${NUM(t.approved)} onaylı · ${NUM(t.listed)} yayında`, href: "/admin/isletmeler" },
    { label: "Onay bekleyen", value: NUM(t.pending), href: "/admin/isletmeler?durum=pending", alert: t.pending > 0 },
    { label: "Kullanıcı", value: NUM(t.users), href: "/admin/kullanicilar" },
    { label: "Rezervasyon", value: NUM(t.appointments), sub: `son 30 gün: ${NUM(t.appointments30)}`, href: "/admin/rezervasyonlar" },
    { label: "Aktif abonelik", value: NUM(t.activeSubs), sub: t.expiringSubs ? `${t.expiringSubs} tanesi 14 gün içinde bitiyor` : undefined, href: "/admin/abonelikler", alert: t.expiringSubs > 0 },
    { label: "Tahsilat (toplam)", value: TL(t.revenueTl), sub: `son 30 gün: ${TL(t.revenue30)}`, href: "/admin/odemeler" },
    { label: "Açık destek", value: NUM(t.openTickets), href: "/admin/destek", alert: t.openTickets > 0 },
    { label: "Bekleyen yorum", value: NUM(t.pendingReviews), href: "/admin/yorumlar?durum=pending", alert: t.pendingReviews > 0 },
  ];
  const maxA = Math.max(1, ...rep.months.map((m) => m.appointments));
  return (
    <>
      <div className="adm-head"><div><h1>Genel bakış</h1><p>Platformun güncel durumu ve bekleyen işler.</p></div></div>
      <div className="adm-kpis">
        {kpis.map((k) => {
          const inner = <><span>{k.label}</span><strong>{k.value}</strong>{k.sub && <small>{k.sub}</small>}</>;
          return k.href ? <Link key={k.label} href={k.href} className={`adm-kpi${k.alert ? " is-alert" : ""}`}>{inner}</Link> : <div key={k.label} className="adm-kpi">{inner}</div>;
        })}
      </div>
      <div className="adm-grid2">
        <section className="adm-card">
          <header><h2>Onay bekleyen işletmeler</h2><Link className="adm-btn" href="/admin/isletmeler?durum=pending">Tümü</Link></header>
          {pending.length === 0 ? <p className="adm-muted">Onay bekleyen işletme yok.</p> : (
            <ul className="adm-list">
              {pending.map((x) => (
                <li key={x.id}><span><strong>{x.name}</strong> <span className="adm-muted">· {x.sector ? SECTORS[x.sector as SectorKey]?.label : "—"} · {x.city}</span></span><span className="adm-muted">{DAY(x.createdAt)} · {APPROVAL_LABEL[x.approvalStatus]}</span></li>
              ))}
            </ul>
          )}
        </section>
        <section className="adm-card">
          <header><h2>Açık destek talepleri</h2><Link className="adm-btn" href="/admin/destek">Tümü</Link></header>
          {tickets.length === 0 ? <p className="adm-muted">Açık talep yok.</p> : (
            <ul className="adm-list">
              {tickets.slice(0, 6).map((x) => (
                <li key={x.id}><span><Link href={`/admin/destek?t=${x.id}`}><strong>{x.subject}</strong></Link> <span className="adm-muted">· {x.tenantName}</span></span><span className="adm-muted">{TICKET_STATUS[x.status]} · {DAY(x.updatedAt)}</span></li>
              ))}
            </ul>
          )}
        </section>
        <section className="adm-card">
          <header><h2>Aylık rezervasyon</h2><Link className="adm-btn" href="/admin/raporlar">Raporlar</Link></header>
          <div className="adm-bars">
            {rep.months.map((m) => <div key={m.month} className="adm-bar"><span>{m.month}</span><i style={{ width: `${(m.appointments / maxA) * 100}%` }} /><b>{NUM(m.appointments)}</b></div>)}
          </div>
        </section>
        <section className="adm-card">
          <header><h2>Son yönetici işlemleri</h2><Link className="adm-btn" href="/admin/kayitlar">Tümü</Link></header>
          <AuditList rows={audit} compact />
        </section>
      </div>
    </>
  );
}
