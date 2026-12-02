import Link from "next/link";
import { getDb } from "@/lib/db";
import { commissionReport } from "@/lib/admin-billing";
import { CommissionRates } from "./CommissionRates";
import { MONTH, NUM, TL } from "../fmt";

export const dynamic = "force-dynamic";

// Komisyonlar: abonelik ödemeleri üzerinden paket bazlı oranlar ve yıllık döküm.
export default async function CommissionsPage({ searchParams }: { searchParams: Promise<{ yil?: string }> }) {
  const sp = await searchParams;
  const now = new Date().getFullYear();
  const year = Number(sp.yil) >= 2024 && Number(sp.yil) <= now + 1 ? Number(sp.yil) : now;
  const r = await commissionReport(getDb(), year);
  const pkg = (id: string) => r.rates.find((x) => x.packageId === id)?.name ?? id;
  return (
    <>
      <div className="adm-head"><div><h1>Komisyonlar</h1><p>Komisyon, firmalardan alınan abonelik ödemesi (indirim sonrası tutar) üzerinden paket oranıyla hesaplanır. Oran değişikliği yalnız yeni ödemelere uygulanır; eski ödemeler kayıt anındaki oranla kalır.</p></div>
        <div className="adm-tabs">{[now - 1, now].map((y) => <Link key={y} href={`?yil=${y}`} aria-current={y === year ? "true" : undefined}>{y}</Link>)}</div>
      </div>
      <div className="adm-kpis">
        <div className="adm-kpi"><span>{year} tahsilat</span><strong>{TL(r.totals.amountTl)}</strong><small>{NUM(r.totals.count)} ödeme</small></div>
        <div className="adm-kpi"><span>{year} komisyon</span><strong>{TL(r.totals.commissionTl)}</strong></div>
      </div>
      <div className="adm-grid2">
        <section className="adm-card"><h2>Paket oranları</h2><CommissionRates rates={r.rates} /></section>
        <section className="adm-card">
          <h2>Pakete göre ({year})</h2>
          <div className="adm-tablewrap"><table className="adm-table"><thead><tr><th>Paket</th><th className="num">Ödeme</th><th className="num">Tahsilat</th><th className="num">Komisyon</th></tr></thead>
            <tbody>{r.byPackage.length === 0 ? <tr><td colSpan={4} className="adm-empty">Ödeme yok.</td></tr> : r.byPackage.map((x) => <tr key={x.packageId}><td>{pkg(x.packageId)}</td><td className="num">{NUM(x.count)}</td><td className="num">{TL(x.amountTl)}</td><td className="num">{TL(x.commissionTl)}</td></tr>)}</tbody></table></div>
        </section>
      </div>
      <section className="adm-card">
        <h2>Aylık döküm ({year})</h2>
        <div className="adm-tablewrap"><table className="adm-table"><thead><tr><th>Ay</th><th className="num">Ödeme</th><th className="num">Tahsilat</th><th className="num">Komisyon</th></tr></thead>
          <tbody>{r.months.map((m) => <tr key={m.month}><td>{MONTH(m.month)}</td><td className="num">{NUM(m.count)}</td><td className="num">{TL(m.amountTl)}</td><td className="num">{TL(m.commissionTl)}</td></tr>)}</tbody></table></div>
      </section>
    </>
  );
}
