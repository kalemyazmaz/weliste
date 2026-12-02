import { getModules } from "@/lib/modules";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { listAppointmentsRange } from "@/lib/appointments";
import { listProducts } from "@/lib/products";
import { listCustomers } from "@/lib/customers";
import { listNotes } from "@/lib/studio-notes";
import { listVenueInquiries } from "@/lib/venue";
import { moduleAppliesTo } from "@/lib/module-catalog";
import { getProfile, listServices, listStaff } from "@/lib/workspace";
import { isSectorKey, SECTORS } from "@/lib/sectors";
import { AppointmentCalendar, type View } from "./AppointmentCalendar";
import { ReminderList } from "./ReminderList";
import { PanelShell } from "@/components/panel-shell";
import { listQueuedReminders, queueReminders } from "@/lib/reminders";
import { ALL_SCOPE, scopeFor } from "@/lib/scope";
import { permsFor } from "@/lib/staff-perms";

export const dynamic = "force-dynamic";

const DAY_KEY = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Istanbul" });

function shiftDay(day: string, delta: number): string {
  const d = new Date(`${day}T12:00:00+03:00`);
  d.setTime(d.getTime() + delta * 86400000);
  return DAY_KEY.format(d);
}

// Görünüme göre gösterilen aralık: [from, to). Ay görünümü pazartesiden başlayan 6 haftalık ızgaradır.
function rangeFor(view: View, day: string): { from: string; to: string } {
  const monday = (d: string) => shiftDay(d, -((new Date(`${d}T12:00:00+03:00`).getUTCDay() + 6) % 7));
  if (view === "hafta") { const f = monday(day); return { from: f, to: shiftDay(f, 7) }; }
  if (view === "ay") { const f = monday(`${day.slice(0, 7)}-01`); return { from: f, to: shiftDay(f, 42) }; }
  if (view === "liste") return { from: day, to: shiftDay(day, 30) };
  return { from: day, to: shiftDay(day, 1) };
}
const VIEWS: View[] = ["gun", "hafta", "ay", "liste"];

// Randevu sektörü işletmelerinin günlük randevu ekranı. Yalnızca üyeler görür.
export default async function AppointmentsPage({ params, searchParams }: { params: Promise<{ tenantId: string }>; searchParams: Promise<{ gun?: string; tel?: string; ad?: string; gorunum?: string }> }) {
  const { tenantId } = await params;
  const { gun, tel, ad, gorunum } = await searchParams;
  const view: View = VIEWS.includes(gorunum as View) ? (gorunum as View) : "gun";
  const initialPhone = tel && /^\d{10,15}$/.test(tel) ? tel : "";
  const initialName = ad ? ad.slice(0, 120) : "";
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/randevular`)}`);

  const role = await membershipRole(db, user.id, tenantId);
  if (!role) notFound();
  const scope = await scopeFor(db, tenantId, user.id, role);
  // "Tüm takvimi görsün" yetkisi: okuma kapsamı genişler, yazma kapsamı (scope) aynı kalır.
  const perms = await permsFor(db, tenantId, user.id, role);
  const viewScope = perms.viewAll ? ALL_SCOPE : scope;
  const tenant = await getTenant(db, tenantId);
  const modules = await getModules(db, tenantId);
  if (!tenant) notFound();

  const today = DAY_KEY.format(new Date());
  const day = gun && /^\d{4}-\d{2}-\d{2}$/.test(gun) && !Number.isNaN(new Date(`${gun}T12:00:00+03:00`).getTime()) ? gun : today;
  const range = rangeFor(view, day);
  const [items, services, staff, profile, products, customers] = await Promise.all([
    listAppointmentsRange(db, tenantId, range.from, range.to, viewScope),
    listServices(db, tenantId),
    listStaff(db, tenantId),
    getProfile(db, tenantId),
    modules.products ? listProducts(db, tenantId) : Promise.resolve(null),
    listCustomers(db, tenantId, scope),
  ]);
  // Haftalık özet (bugünün haftası): bugün ve hafta sayısı, doluluk = randevu dakikası / (açık dakika × aktif personel).
  const weekRange = rangeFor("hafta", today);
  const weekItems = view === "hafta" && range.from === weekRange.from ? items : await listAppointmentsRange(db, tenantId, weekRange.from, weekRange.to, viewScope);
  const live = weekItems.filter((a) => a.status !== "iptal");
  const dayKey = (iso: string) => DAY_KEY.format(new Date(iso));
  let openMin = 0;
  for (let d = weekRange.from; d < weekRange.to; d = shiftDay(d, 1)) {
    const h = profile.dayHours[new Date(`${d}T12:00:00+03:00`).getUTCDay()];
    if (h) openMin += h.close - h.open;
  }
  const capacity = openMin * (viewScope.all ? Math.max(1, staff.filter((x) => x.active).length) : 1);
  const booked = live.reduce((sum, a) => sum + (new Date(a.endsAt).getTime() - new Date(a.startsAt).getTime()) / 60000, 0);
  const week = {
    from: weekRange.from, to: weekRange.to,
    today: live.filter((a) => dayKey(a.startsAt) === today).length,
    total: live.length,
    occupancy: capacity > 0 ? Math.min(1, booked / capacity) : null,
  };
  const todayFlow = weekItems.filter((a) => dayKey(a.startsAt) === today);
  // Mobil hafta şeridi: seçili günün haftası; her gün için doluluk (müsait / kısmen / dolu / kapalı).
  const stripRange = rangeFor("hafta", day);
  const stripItems = stripRange.from === range.from && view === "hafta" ? items
    : stripRange.from === weekRange.from ? weekItems
    : await listAppointmentsRange(db, tenantId, stripRange.from, stripRange.to, viewScope);
  const heads = viewScope.all ? Math.max(1, staff.filter((x) => x.active).length) : 1;
  const strip: Array<{ day: string; load: "kapali" | "bos" | "kismen" | "dolu"; count: number }> = [];
  for (let d = stripRange.from; d < stripRange.to; d = shiftDay(d, 1)) {
    const h = profile.dayHours[new Date(`${d}T12:00:00+03:00`).getUTCDay()];
    const dayLive = stripItems.filter((a) => a.status !== "iptal" && dayKey(a.startsAt) === d);
    const mins = dayLive.reduce((sum, a) => sum + (new Date(a.endsAt).getTime() - new Date(a.startsAt).getTime()) / 60000, 0);
    const cap = h ? (h.close - h.open) * heads : 0;
    const load = !h ? "kapali" : mins === 0 ? "bos" : cap > 0 && mins / cap >= 0.8 ? "dolu" : "kismen";
    strip.push({ day: d, load, count: dayLive.length });
  }
  const notes = await listNotes(db, tenantId, 20);
  // Teklif talepleri yalnızca bu modülün olduğu sektörlerde (düğün salonu, organizasyon).
  const inquiries = moduleAppliesTo("venue_inquiries", tenant.sector) && modules.venue_inquiries !== false
    ? (await listVenueInquiries(db, tenantId)).filter((q) => q.status === "yeni").slice(0, 5)
    : null;
  // Yaklaşan randevuların hatırlatmaları kuyruğa alınır; bekleyenler panelde listelenir.
  await queueReminders(db, tenantId);
  const reminders = await listQueuedReminders(db, tenantId, scope);
  // Personel rengi ve salt okunur işaret (kendi kaydı olmayan randevular, sahip dışında).
  const colorOf = new Map(staff.map((x) => [x.id, x.color]));
  const decorate = <T extends { staffId: string | null }>(a: T) => ({
    ...a,
    staffColor: (a.staffId && colorOf.get(a.staffId)) || "",
    readOnly: !scope.all && a.staffId !== scope.staffId,
  });
  const sectorLabel = tenant.sector && isSectorKey(tenant.sector) ? SECTORS[tenant.sector].label : null;

  return (
    <PanelShell
      tenantId={tenantId}
      tenantName={tenant.name}
      sectorLabel={sectorLabel}
      current="randevular"
      modules={modules}
      role={role!}
      publicHref={tenant.sector && isSectorKey(tenant.sector) ? `/randevu/${tenant.sector}/${tenantId}` : null}
      title="Randevular"
      hideTitle
    >

      {!tenant.sector || !isSectorKey(tenant.sector) ? (
        <section style={{ padding: 16, borderRadius: 12, border: "1px solid var(--border)" }}>
          <p style={{ margin: 0 }}>Bu işletmenin randevu sektörü seçilmemiş. Randevu almak için sektör gereklidir.</p>
        </section>
      ) : (
        <>
          <AppointmentCalendar
            tenantId={tenantId}
            view={view}
            day={day}
            today={today}
            rangeFrom={range.from}
            rangeTo={range.to}
            items={items.map(decorate)}
            services={services.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, durationMin: s.durationMin, priceTl: s.priceTl }))}
            staff={staff.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, color: s.color, photo: s.photo, online: s.online }))}
            products={products}
            customers={customers.map((c) => ({ phone: c.phone, name: c.name }))}
            dayHours={profile.dayHours}
            ownStaffOnly={!scope.all}
            staffFilter={viewScope.all}
            week={week}
            strip={strip}
            todayFlow={todayFlow.map(decorate)}
            maskPhones={perms.hidePhones}
            notes={notes}
            inquiries={inquiries}
            initialPhone={initialPhone}
            initialName={initialName}
          />
          {modules.reminders && !perms.hidePhones && <ReminderList tenantId={tenantId} items={reminders} />}
        </>
      )}
    </PanelShell>
  );
}
