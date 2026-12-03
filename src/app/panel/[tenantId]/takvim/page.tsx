import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { getModules } from "@/lib/modules";
import { moduleAppliesTo } from "@/lib/module-catalog";
import { listVenueHalls, listVenueSessions } from "@/lib/venue";
import { getReservation, getVenueSettings, listMenuItems, listPackages } from "@/lib/venue-booking";
import { SECTORS, isSectorKey } from "@/lib/sectors";
import { PanelShell } from "@/components/panel-shell";
import { VenueCalendar } from "./VenueCalendar";

export const dynamic = "force-dynamic";

// Seanslı takvim: düğün salonu gündüz / gece seansları, salonlar ve ortak görünüm.
export default async function VenueCalendarPage({ params, searchParams }: { params: Promise<{ tenantId: string }>; searchParams: Promise<{ r?: string }> }) {
  const { tenantId } = await params;
  const { r } = await searchParams;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/takvim`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (!role) notFound();
  const tenant = await getTenant(db, tenantId);
  if (!tenant || !tenant.sector || !isSectorKey(tenant.sector)) notFound();
  const modules = await getModules(db, tenantId);
  if (!moduleAppliesTo("venue_calendar", tenant.sector) || !modules.venue_calendar) notFound();
  // ?r=<rezervasyon> ile gelinirse (ör. müşteri kartından) o ay açılır ve rezervasyon ekranı gösterilir.
  const opened = r ? await getReservation(db, tenantId, r).catch(() => null) : null;
  const date = opened?.date ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const ym = date.slice(0, 7);
  const lastDay = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
  const [halls, items, menu, packages, settings] = await Promise.all([
    listVenueHalls(db, tenantId), listVenueSessions(db, tenantId, `${ym}-01`, `${ym}-${String(lastDay).padStart(2, "0")}`),
    listMenuItems(db, tenantId), listPackages(db, tenantId), getVenueSettings(db, tenantId),
  ]);
  const initialOpen = opened && opened.hallId
    ? { id: opened.id, slot: { date: opened.date, slot: opened.slot, hallId: opened.hallId, hallName: opened.hallName } }
    : null;

  return (
    <PanelShell
      tenantId={tenantId}
      tenantName={tenant.name}
      sectorLabel={SECTORS[tenant.sector].label}
      current="takvim"
      modules={modules}
      role={role}
      publicHref={`/randevu/${tenant.sector}/${tenantId}`}
      title="Seanslı takvim"
    >
      <VenueCalendar tenantId={tenantId} initialHalls={halls} initialItems={items} initialDate={date} catalog={{ menu, packages, settings }} initialOpen={initialOpen} />
    </PanelShell>
  );
}
