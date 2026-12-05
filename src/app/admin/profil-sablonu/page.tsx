import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

// İşletme profil şablonu düzenleyicisi: yayındaki bir firmanın sayfası düzenleme modunda açılır
// (şablon tüm firmalara uygulanır; içeriği en dolu firma örnek olarak seçilir). ?firma= ile belirli firma açılabilir.
export default async function ProfileTemplatePage({ searchParams }: { searchParams: Promise<{ firma?: string }> }) {
  const { firma } = await searchParams;
  const r = await getDb().transaction((tx) => tx.query<{ tenant_id: string; sector: string }>(
    `SELECT b.tenant_id, b.sector FROM booking_listings b JOIN tenants t ON t.id = b.tenant_id
     WHERE b.published AND t.approval_status = 'approved' AND ($1::text IS NULL OR b.tenant_id = $1)
     ORDER BY b.featured DESC, char_length(b.description) DESC, b.updated_at DESC LIMIT 1`, [firma || null]));
  const x = r.rows[0];
  if (x) redirect(`/randevu/${x.sector}/${x.tenant_id}?duzenle=1`);
  return (
    <div className="adm-head"><div><h1>İşletme profil şablonu</h1><p>Düzenleyiciyi açmak için sitede yayında olan en az bir onaylı firma gerekiyor.</p></div></div>
  );
}
