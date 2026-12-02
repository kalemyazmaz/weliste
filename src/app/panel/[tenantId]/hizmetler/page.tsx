import { servicePerformance } from "@/lib/service-performance";
import { getModules } from "@/lib/modules";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { listServices } from "@/lib/workspace";
import { listProducts } from "@/lib/products";
import { PanelShell } from "@/components/panel-shell";
import { SECTORS, type SectorKey } from "@/lib/sectors";
import { ServiceCards } from "./ServiceCards";
import { ProductCards } from "./ProductCards";

export const dynamic = "force-dynamic";

// Hizmetler: müşterinin randevu alırken seçtiği hizmetler, süre ve fiyatlar.
export default async function ServicesPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/hizmetler`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (!role) notFound();
  const tenant = await getTenant(db, tenantId);
  const modules = await getModules(db, tenantId);
  if (!tenant || !tenant.sector) notFound();
  const services = await listServices(db, tenantId);
  const products = await listProducts(db, tenantId);
  const perf = await servicePerformance(db, tenantId);

  return (
    <PanelShell
      tenantId={tenantId}
      tenantName={tenant.name}
      sectorLabel={SECTORS[tenant.sector as SectorKey]?.label ?? null}
      current="hizmetler"
      modules={modules}
      role={role}
      publicHref={`/randevu/${tenant.sector}/${tenantId}`}
      title="Hizmetler"
      hideTitle
    >
      <ServiceCards tenantId={tenantId} services={services} isOwner={role === "owner"} sector={tenant.sector} perf={perf} />
      {modules.products && <section className="ks-card sv-products">
        <header className="ks-card__head"><div><p className="ap-eyebrow"><i aria-hidden="true" />Satış artırıcı ek ürünler</p><h2>Ek ürünler ve opsiyonlar</h2><p>Randevuya veya satışa tek tıkla eklenebilen ürünler.</p></div></header>
        <ProductCards tenantId={tenantId} products={products} isOwner={role === "owner"} />
      </section>}
    </PanelShell>
  );
}
