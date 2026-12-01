import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { getModules } from "@/lib/modules";
import { moduleAppliesTo } from "@/lib/module-catalog";
import { listAlbums } from "@/lib/albums";
import { listCustomers } from "@/lib/customers";
import { scopeFor } from "@/lib/scope";
import { storageDriver } from "@/lib/storage";
import { isSectorKey, SECTORS } from "@/lib/sectors";
import { PanelShell } from "@/components/panel-shell";
import { AlbumList } from "./AlbumList";

export const dynamic = "force-dynamic";

// Albüm tasarımı: yalnızca fotoğrafçı sektöründe ve modül açıkken görünür.
export default async function AlbumsPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/albumler`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (!role) notFound();
  const tenant = await getTenant(db, tenantId);
  if (!tenant || !tenant.sector || !isSectorKey(tenant.sector)) notFound();
  const modules = await getModules(db, tenantId);
  if (!moduleAppliesTo("albums", tenant.sector) || !modules.albums) notFound();
  const [albums, customers] = await Promise.all([
    listAlbums(db, tenantId),
    scopeFor(db, tenantId, user.id, role).then((scope) => listCustomers(db, tenantId, scope)),
  ]);

  return (
    <PanelShell tenantId={tenantId} tenantName={tenant.name} sectorLabel={SECTORS[tenant.sector].label} current="albumler" modules={modules} role={role} publicHref={`/randevu/${tenant.sector}/${tenantId}`} title="Albümler" hideTitle>
      <AlbumList tenantId={tenantId} initial={albums} storageReady={storageDriver() !== "none"} customers={customers.map((c) => ({ phone: c.phone, name: c.name }))} />
    </PanelShell>
  );
}
