import { Db, withTenant } from "./db";
import { getTenant } from "./service";
import { SectorKey } from "./sectors";

// Müşteri tarafı okumaları (oturumsuz). Yalnızca yayındaki işletmeler görünür.

export interface SectorListing {
  tenantId: string;
  name: string;
  city: string;
  description: string;
}

export async function listSectorListings(db: Db, sector: SectorKey): Promise<SectorListing[]> {
  const res = await db.transaction((tx) =>
    tx.query<Record<string, unknown>>(
      "SELECT b.tenant_id, b.name, b.city, b.description FROM booking_listings b JOIN tenants t ON t.id = b.tenant_id WHERE b.sector = $1 AND b.published AND t.approval_status = 'approved' ORDER BY b.name",
      [sector],
    ),
  );
  return res.rows.map((r) => ({
    tenantId: String(r.tenant_id),
    name: String(r.name),
    city: String(r.city),
    description: String(r.description),
  }));
}

export interface HomeListing { tenantId: string; name: string; city: string; sector: SectorKey; description: string }

// Ana sayfa: en yeni yayındaki firmalar ve öne çıkanlar (sektör sınırı yok).
export async function listHomeListings(db: Db): Promise<{ newest: HomeListing[]; featured: HomeListing[] }> {
  const res = await db.transaction((tx) =>
    tx.query<Record<string, unknown>>(
      "SELECT b.tenant_id, b.name, b.city, b.sector, b.description, b.featured FROM booking_listings b JOIN tenants t ON t.id = b.tenant_id WHERE b.published AND t.approval_status = 'approved' ORDER BY b.updated_at DESC LIMIT 60",
    ),
  );
  const all = res.rows.map((r) => ({
    tenantId: String(r.tenant_id), name: String(r.name), city: String(r.city), sector: r.sector as SectorKey,
    description: String(r.description), featured: Boolean(r.featured),
  }));
  return {
    newest: all.slice(0, 6).map(({ featured: _f, ...x }) => x),
    featured: all.filter((x) => x.featured).slice(0, 6).map(({ featured: _f, ...x }) => x),
  };
}

export interface BookingPageData {
  tenantId: string;
  name: string;
  city: string;
  sector: SectorKey;
  description: string;
  services: Array<{ id: string; name: string; priceTl: number; durationMin: number; guestCount: number | null; menu: string | null; features: string[]; tag: string;
    durationType: string; depositTl: number; vatRate: number; vatIncluded: boolean; deliverables: Array<{ name: string; qty: string }> }>;
  staff: Array<{ id: string; name: string; role: string }>;
  dayHours: Array<{ open: number; close: number } | null> | null;
}

// Randevu sayfası verisi. Sektörü olmayan veya yayında olmayan işletme için null döner.
export async function getBookingPage(db: Db, tenantId: string): Promise<BookingPageData | null> {
  const tenant = await getTenant(db, tenantId);
  if (!tenant || !tenant.sector || tenant.approvalStatus !== "approved") return null;
  return withTenant(db, tenantId, async (tx) => {
    const p = await tx.query<Record<string, unknown>>("SELECT published, description, day_hours FROM tenant_profiles WHERE tenant_id = $1", [tenantId]);
    if (!p.rows[0] || !p.rows[0].published) return null;
    const services = await tx.query<Record<string, unknown>>(
      "SELECT id, name, price_tl::text AS price_tl, duration_min, guest_count, menu, features, tag, duration_type, deposit_tl::text AS deposit_tl, vat_rate, vat_included, deliverables FROM services WHERE active ORDER BY created_at",
    );
    // Herkese açık sayfada yalnızca aktif personel görünür.
    const staff = await tx.query<Record<string, unknown>>("SELECT id, name, role FROM staff WHERE active ORDER BY created_at");
    const dh = p.rows[0].day_hours;
    return {
      tenantId: tenant.id,
      name: tenant.name,
      city: tenant.city,
      sector: tenant.sector as SectorKey,
      description: String(p.rows[0].description ?? ""),
      services: services.rows.map((s) => ({
        id: String(s.id),
        name: String(s.name),
        priceTl: Number(s.price_tl),
        durationMin: Number(s.duration_min),
        guestCount: s.guest_count === null ? null : Number(s.guest_count),
        menu: s.menu ? String(s.menu) : null,
        features: String(s.features ?? "").split("\n").map((l) => l.trim()).filter(Boolean),
        tag: String(s.tag ?? ""),
        durationType: String(s.duration_type ?? "saatlik"),
        depositTl: Number(s.deposit_tl ?? 0),
        vatRate: Number(s.vat_rate ?? 20),
        vatIncluded: s.vat_included !== false,
        deliverables: Array.isArray(s.deliverables) ? (s.deliverables as Array<{ name?: unknown; qty?: unknown }>).map((d) => ({ name: String(d.name ?? ""), qty: String(d.qty ?? "") })).filter((d) => d.name) : [],
      })),
      staff: staff.rows.map((s) => ({ id: String(s.id), name: String(s.name), role: String(s.role) })),
      dayHours: Array.isArray(dh) && dh.length === 7 ? (dh as Array<{ open: number; close: number } | null>).map((h) => (h ? { open: Number(h.open), close: Number(h.close) } : null)) : null,
    };
  });
}

export interface SectorCard {
  tenantId: string; name: string; city: string; description: string; sector: SectorKey;
  logo: string | null; cover: string | null;
  services: string[]; serviceCount: number; minPriceTl: number | null;
  rating: { average: number; count: number }; amenities: string[];
}

// Liste kartları: logo, kapak, konum, hizmet adları ve en düşük fiyat.
// Kiracıya özel tablolar (profil, hizmetler) kiracı bağlamında okunur.
export async function toSectorCards(db: Db, listings: Array<{ tenantId: string; name: string; city: string; description: string; sector: SectorKey }>): Promise<SectorCard[]> {
  return Promise.all(
    listings.map((l) =>
      withTenant(db, l.tenantId, async (tx) => {
        const p = await tx.query<{ logo: string | null; cover: string | null; amenities: unknown }>("SELECT logo, cover, amenities FROM tenant_profiles");
        const rv = await tx.query<{ a: string | null; n: number }>("SELECT avg(rating)::text AS a, count(*)::int AS n FROM reviews WHERE status = 'shown'");
        const s = await tx.query<{ name: string; price: string }>("SELECT name, price_tl::text AS price FROM services WHERE active ORDER BY created_at");
        const prices = s.rows.map((x) => Number(x.price)).filter((x) => x > 0);
        return {
          tenantId: l.tenantId, name: l.name, city: l.city, description: l.description, sector: l.sector,
          logo: p.rows[0]?.logo ?? null, cover: p.rows[0]?.cover ?? null,
          services: s.rows.map((x) => String(x.name)), serviceCount: s.rows.length,
          minPriceTl: prices.length ? Math.min(...prices) : null,
          rating: { average: rv.rows[0]?.a ? Math.round(Number(rv.rows[0].a) * 10) / 10 : 0, count: rv.rows[0]?.n ?? 0 },
          amenities: Array.isArray(p.rows[0]?.amenities) ? (p.rows[0].amenities as unknown[]).map(String).slice(0, 6) : [],
        } satisfies SectorCard;
      }),
    ),
  );
}

export async function listSectorCards(db: Db, sector: SectorKey, limit = 24): Promise<SectorCard[]> {
  return toSectorCards(db, (await listSectorListings(db, sector)).slice(0, limit).map((l) => ({ ...l, sector })));
}
