import { Db, withTenant } from "./db";
import { toSectorCards, type SectorCard } from "./booking-public";
import type { SectorKey } from "./sectors";
import { PROVINCE_COORDS, distanceKm, matchProvince } from "./tr-coords";

// Ana sayfa verisi. Yalnızca gerçek kayıtlar kullanılır: yayındaki ve onaylı firmalar, gösterimdeki müşteri yorumları.
// Veri yoksa ilgili bölüm sayfada gösterilmez (uydurma sayı ya da yorum yok).

export interface HomeData {
  total: number;
  cityCount: number;
  bySector: Record<string, { count: number; names: string[] }>;
  cards: SectorCard[];
  topRated: SectorCard[];
  avgRating: number | null;
  reviewCount: number;
  reviews: Array<{ firm: string; sector: SectorKey; city: string; customerName: string; rating: number; body: string }>;
}

// sectors: yalnızca aktif kategoriler (yönetimde kapatılan ya da eski sektörlerin firmaları gösterilmez).
export async function getHomeData(db: Db, sectors: string[]): Promise<HomeData> {
  const r = await db.transaction((tx) => tx.query<Record<string, unknown>>(
    `SELECT b.tenant_id, b.name, b.city, b.sector, b.description, b.featured
     FROM booking_listings b JOIN tenants t ON t.id = b.tenant_id
     WHERE b.published AND t.approval_status = 'approved' AND b.sector = ANY($1) ORDER BY b.featured DESC, b.updated_at DESC LIMIT 500`, [sectors]));
  const all = r.rows.map((x) => ({ tenantId: String(x.tenant_id), name: String(x.name), city: String(x.city), sector: x.sector as SectorKey, description: String(x.description) }));
  const bySector: HomeData["bySector"] = {};
  for (const l of all) {
    const s = (bySector[l.sector] ??= { count: 0, names: [] });
    s.count++;
    if (s.names.length < 3) s.names.push(l.name);
  }
  const cityCount = new Set(all.map((l) => l.city.trim().toLocaleLowerCase("tr-TR")).filter(Boolean)).size;
  // Kartlar: her sektörden en fazla 6 firma (öne çıkanlar önce).
  const picked: typeof all = [];
  const per: Record<string, number> = {};
  for (const l of all) { if ((per[l.sector] ?? 0) < 6) { picked.push(l); per[l.sector] = (per[l.sector] ?? 0) + 1; } }
  const cards = await toSectorCards(db, picked.slice(0, 24));
  const rated = cards.filter((c) => c.rating.count > 0);
  const reviewCount = rated.reduce((a, c) => a + c.rating.count, 0);
  const avgRating = reviewCount ? Math.round((rated.reduce((a, c) => a + c.rating.average * c.rating.count, 0) / reviewCount) * 10) / 10 : null;
  const topRated = [...rated].sort((a, b) => b.rating.average - a.rating.average || b.rating.count - a.rating.count).slice(0, 3);
  // Yorumlar: puanı yüksek firmalardan, gösterimdeki (onaylı) ve en az 4 yıldızlı birer yorum.
  const reviews: HomeData["reviews"] = [];
  for (const c of [...rated].sort((a, b) => b.rating.count - a.rating.count).slice(0, 6)) {
    const rv = await withTenant(db, c.tenantId, (tx) => tx.query<{ customer_name: string; rating: number; body: string }>(
      "SELECT customer_name, rating, body FROM reviews WHERE status = 'shown' AND rating >= 4 AND char_length(body) >= 20 ORDER BY created_at DESC LIMIT 1"));
    const x = rv.rows[0];
    if (x) reviews.push({ firm: c.name, sector: c.sector, city: c.city, customerName: String(x.customer_name), rating: Number(x.rating), body: String(x.body).slice(0, 260) });
    if (reviews.length >= 3) break;
  }
  return { total: all.length, cityCount, bySector, cards, topRated, avgRating, reviewCount, reviews };
}

// Yakındaki firmalar: seçilen ilin merkezine uzaklığa göre (aynı il önce). İli tanınmayan firmalar listelenmez.
export interface NearbyCard extends SectorCard { province: string; km: number }
export async function listNearby(db: Db, province: string, sectors: string[], sector?: string | null, limit = 48): Promise<NearbyCard[]> {
  const origin = PROVINCE_COORDS[province];
  if (!origin) return [];
  const r = await db.transaction((tx) => tx.query<Record<string, unknown>>(
    `SELECT b.tenant_id, b.name, b.city, b.sector, b.description
     FROM booking_listings b JOIN tenants t ON t.id = b.tenant_id
     WHERE b.published AND t.approval_status = 'approved' AND b.sector = ANY($2) AND ($1::text IS NULL OR b.sector = $1) LIMIT 1000`, [sector || null, sectors]));
  const ranked = r.rows
    .map((x) => {
      const p = matchProvince(String(x.city));
      return p ? { tenantId: String(x.tenant_id), name: String(x.name), city: String(x.city), sector: x.sector as SectorKey, description: String(x.description), province: p, km: p === province ? 0 : Math.round(distanceKm(origin, PROVINCE_COORDS[p])) } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.km - b.km || a.name.localeCompare(b.name, "tr"))
    .slice(0, limit);
  const cards = await toSectorCards(db, ranked);
  return cards.map((c, i) => ({ ...c, province: ranked[i].province, km: ranked[i].km }));
}
