import { getDb } from "@/lib/db";
import { platformReport } from "@/lib/admin-platform";
import { MONTH, NUM, TL } from "../fmt";

export const dynamic = "force-dynamic";

function Bars({ rows, value, fmt }: { rows: Array<{ label: string; v: number }>; value?: string; fmt: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.v));
  return (
    <div className="adm-bars" aria-label={value}>
      {rows.map((r) => <div key={r.label} className="adm-bar"><span>{r.label}</span><i style={{ width: `${(r.v / max) * 100}%` }} /><b>{fmt(r.v)}</b></div>)}
    </div>
  );
}

// Platform performansı: son 12 ay; kategori ve paket dağılımı; en çok rezervasyon alan firmalar.
export default async function ReportsPage() {
  const r = await platformReport(getDb(), 12);
  const m = r.months;
  const sum = (k: "tenants" | "users" | "appointments" | "revenueTl" | "commissionTl") => m.reduce((s, x) => s + x[k], 0);
  return (
    <>
      <div className="adm-head"><div><h1>Raporlar</h1><p>Son 12 ayın platform performansı. Tahsilatlar Ödemeler sayfasındaki kayıtlardan hesaplanır.</p></div></div>
      <div className="adm-kpis">
        <div className="adm-kpi"><span>Yeni işletme (12 ay)</span><strong>{NUM(sum("tenants"))}</strong></div>
        <div className="adm-kpi"><span>Yeni kullanıcı (12 ay)</span><strong>{NUM(sum("users"))}</strong></div>
        <div className="adm-kpi"><span>Rezervasyon (12 ay)</span><strong>{NUM(sum("appointments"))}</strong></div>
        <div className="adm-kpi"><span>Tahsilat (12 ay)</span><strong>{TL(sum("revenueTl"))}</strong></div>
        <div className="adm-kpi"><span>Komisyon (12 ay)</span><strong>{TL(sum("commissionTl"))}</strong></div>
      </div>
      <div className="adm-grid2">
        <section className="adm-card"><h2>Rezervasyon</h2><Bars rows={m.map((x) => ({ label: MONTH(x.month), v: x.appointments }))} fmt={NUM} /></section>
        <section className="adm-card"><h2>Tahsilat</h2><Bars rows={m.map((x) => ({ label: MONTH(x.month), v: x.revenueTl }))} fmt={TL} /></section>
        <section className="adm-card"><h2>Yeni işletme</h2><Bars rows={m.map((x) => ({ label: MONTH(x.month), v: x.tenants }))} fmt={NUM} /></section>
        <section className="adm-card"><h2>Yeni kullanıcı</h2><Bars rows={m.map((x) => ({ label: MONTH(x.month), v: x.users }))} fmt={NUM} /></section>
        <section className="adm-card">
          <h2>Kategorilere göre</h2>
          <div className="adm-tablewrap"><table className="adm-table"><thead><tr><th>Kategori</th><th className="num">İşletme</th><th className="num">Rezervasyon</th></tr></thead>
            <tbody>{r.bySector.map((s) => <tr key={s.key}><td>{s.label}</td><td className="num">{NUM(s.tenants)}</td><td className="num">{NUM(s.appointments)}</td></tr>)}</tbody></table></div>
        </section>
        <section className="adm-card">
          <h2>Paketlere göre</h2>
          <div className="adm-tablewrap"><table className="adm-table"><thead><tr><th>Paket</th><th className="num">İşletme</th><th className="num">Tahsilat</th></tr></thead>
            <tbody>{r.byPlan.map((s) => <tr key={s.plan}><td>{s.plan}</td><td className="num">{NUM(s.tenants)}</td><td className="num">{TL(s.revenueTl)}</td></tr>)}</tbody></table></div>
        </section>
        <section className="adm-card">
          <h2>En çok rezervasyon alan firmalar (90 gün)</h2>
          {r.topTenants.length === 0 ? <p className="adm-muted">Veri yok.</p> : <Bars rows={r.topTenants.map((x) => ({ label: x.name.slice(0, 10), v: x.appointments }))} fmt={NUM} />}
        </section>
      </div>
    </>
  );
}
