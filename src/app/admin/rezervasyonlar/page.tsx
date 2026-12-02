import Link from "next/link";
import { getDb } from "@/lib/db";
import { listAllAppointments } from "@/lib/admin-platform";
import { SECTOR_KEYS, SECTORS, type SectorKey } from "@/lib/sectors";
import { DT, NUM, TL } from "../fmt";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { onaylandi: "Onaylandı", tamamlandi: "Tamamlandı", iptal: "İptal", gelmedi: "Gelmedi" };
const TONE: Record<string, string> = { onaylandi: "info", tamamlandi: "ok", iptal: "bad", gelmedi: "bad" };
const mask = (p: string) => (p.length > 6 ? `${p.slice(0, 4)}•••${p.slice(-3)}` : p);

// Rezervasyonlar: tüm firmaların randevuları (yalnız görüntüleme; değişiklikler firma panelinden yapılır).
export default async function ReservationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const rows = await listAllAppointments(getDb(), { status: sp.durum, sector: sp.kategori, from: sp.bas, to: sp.bit, search: sp.q });
  const total = rows.reduce((s, r) => s + r.priceTl, 0);
  return (
    <>
      <div className="adm-head"><div><h1>Rezervasyonlar</h1><p>Tüm firmaların randevu ve rezervasyonları (en fazla 500 kayıt). Kişisel veri olduğu için telefonlar kısaltılmış gösterilir; değişiklikler firma panelinden yapılır.</p></div></div>
      <form className="adm-filter" method="get">
        <label className="adm-field">Ara<input name="q" defaultValue={sp.q ?? ""} placeholder="Firma veya müşteri" /></label>
        <label className="adm-field">Durum<select name="durum" defaultValue={sp.durum ?? ""}><option value="">Tümü</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="adm-field">Kategori<select name="kategori" defaultValue={sp.kategori ?? ""}><option value="">Tümü</option>{SECTOR_KEYS.map((k) => <option key={k} value={k}>{SECTORS[k].label}</option>)}</select></label>
        <label className="adm-field">Başlangıç<input type="date" name="bas" defaultValue={sp.bas ?? ""} /></label>
        <label className="adm-field">Bitiş<input type="date" name="bit" defaultValue={sp.bit ?? ""} /></label>
        <button className="adm-btn adm-btn--lg adm-btn--primary">Süz</button>
        <Link className="adm-btn adm-btn--lg" href="/admin/rezervasyonlar">Temizle</Link>
      </form>
      <p className="adm-muted" style={{ margin: 0 }}>{NUM(rows.length)} kayıt · hizmet tutarı toplamı {TL(total)}</p>
      <div className="adm-tablewrap">
        <table className="adm-table">
          <thead><tr><th>Tarih</th><th>Firma</th><th>Müşteri</th><th>Hizmet</th><th className="num">Tutar</th><th>Durum</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="adm-empty">Kayıt yok.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id}>
                <td style={{ whiteSpace: "nowrap" }}>{DT(r.startsAt)}</td>
                <td><strong>{r.tenantName}</strong><small>{r.sector ? SECTORS[r.sector as SectorKey]?.label : ""}</small></td>
                <td>{r.customerName}<small>{mask(r.customerPhone)}</small></td>
                <td>{r.serviceName || "—"}</td>
                <td className="num">{r.priceTl ? TL(r.priceTl) : "—"}</td>
                <td><span className={`adm-pill adm-pill--${TONE[r.status] ?? "info"}`}>{STATUS[r.status] ?? r.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
