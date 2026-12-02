import Link from "next/link";
import { getDb } from "@/lib/db";
import { listAdminAudit } from "@/lib/admin-audit";
import { AuditList } from "../AuditList";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = { tenant: "İşletme / üyelik", user: "Kullanıcı", package: "Paket", module: "Modül", settings: "Site ayarı", sector: "Kategori", review: "Yorum", payment: "Ödeme", campaign: "Kampanya", announcement: "Duyuru", page: "Sayfa", ticket: "Destek" };

// Yönetici işlem kayıtları: her yönetim değişikliği kim, ne zaman, ne değişti bilgisiyle saklanır; silinemez.
export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const type = sp.type && sp.type in TYPES ? sp.type : undefined;
  const rows = await listAdminAudit(getDb(), { targetType: type, targetId: sp.id || undefined, actor: sp.kim || undefined, before: sp.once || undefined, limit: 200 });
  const next = rows.length === 200 ? rows[rows.length - 1].createdAt : null;
  const qs = (o: Record<string, string | undefined>) => `?${new URLSearchParams(Object.entries({ type, id: sp.id, kim: sp.kim, ...o }).filter(([, v]) => v) as string[][]).toString()}`;
  return (
    <>
      <div className="adm-head"><div><h1>İşlem kayıtları</h1><p>Yönetim panelinde yapılan her değişiklik: kim, ne zaman, hangi alanı neyden neye değiştirdi. Kayıtlar düzenlenemez ve silinemez.</p></div></div>
      <form className="adm-filter" method="get">
        <label className="adm-field">Tür<select name="type" defaultValue={type ?? ""}><option value="">Tümü</option>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="adm-field">Yönetici e-postası<input name="kim" defaultValue={sp.kim ?? ""} placeholder="ornek@" /></label>
        {sp.id && <input type="hidden" name="id" value={sp.id} />}
        <button className="adm-btn adm-btn--lg adm-btn--primary">Süz</button>
        <Link className="adm-btn adm-btn--lg" href="/admin/kayitlar">Temizle</Link>
      </form>
      {sp.id && <p className="adm-muted">Tek kayıt geçmişi gösteriliyor. <Link href={qs({ id: undefined })}>Tümünü göster</Link></p>}
      <AuditList rows={rows} />
      {next && <Link className="adm-btn" href={qs({ once: next })}>Daha eski kayıtlar →</Link>}
    </>
  );
}
