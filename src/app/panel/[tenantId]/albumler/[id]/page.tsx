import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { getModules } from "@/lib/modules";
import { moduleAppliesTo } from "@/lib/module-catalog";
import { getAlbum, prepress } from "@/lib/albums";
import { listCustomers } from "@/lib/customers";
import { scopeFor } from "@/lib/scope";
import { AppError } from "@/lib/errors";
import { storageDriver } from "@/lib/storage";
import { isSectorKey, SECTORS } from "@/lib/sectors";
import { PanelShell } from "@/components/panel-shell";
import { AlbumEditor } from "./AlbumEditor";

export const dynamic = "force-dynamic";

export default async function AlbumEditorPage({ params }: { params: Promise<{ tenantId: string; id: string }> }) {
  const { tenantId, id } = await params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/albumler/${id}`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (!role) notFound();
  const tenant = await getTenant(db, tenantId);
  if (!tenant || !tenant.sector || !isSectorKey(tenant.sector)) notFound();
  const modules = await getModules(db, tenantId);
  if (!moduleAppliesTo("albums", tenant.sector) || !modules.albums) notFound();
  let album;
  try { album = await getAlbum(db, tenantId, id); } catch (err) { if (err instanceof AppError && err.status === 404) notFound(); throw err; }
  const customers = (await listCustomers(db, tenantId, await scopeFor(db, tenantId, user.id, role))).map((c) => ({ phone: c.phone, name: c.name }));

  return (
    <PanelShell tenantId={tenantId} tenantName={tenant.name} sectorLabel={SECTORS[tenant.sector].label} current="albumler" modules={modules} role={role} publicHref={`/randevu/${tenant.sector}/${tenantId}`} title={album.title} hideTitle>
      <AlbumEditor tenantId={tenantId} initial={album} initialPrepress={prepress(album)} canDelete={role === "owner"} storageReady={storageDriver() !== "none"} customers={customers} />
    </PanelShell>
  );
}
