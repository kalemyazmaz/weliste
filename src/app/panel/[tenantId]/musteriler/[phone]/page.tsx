import { getPayAccount } from "@/lib/pay-account";
import { permsFor } from "@/lib/staff-perms";
import { getInstallmentPlan } from "@/lib/installments";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb, withTenant } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { getModules } from "@/lib/modules";
import { moduleAppliesTo } from "@/lib/module-catalog";
import { listCustomerReservations } from "@/lib/venue-booking";
import { getCustomerDetail } from "@/lib/customers";
import { getCustomerAccount } from "@/lib/customer-account";
import { listCustomerContracts } from "@/lib/contracts";
import { listServices, listStaff } from "@/lib/workspace";
import { listProducts } from "@/lib/products";
import { scopeFor } from "@/lib/scope";
import { isSectorKey, SECTORS } from "@/lib/sectors";
import { PanelShell } from "@/components/panel-shell";
import { CustomerDetailView } from "./CustomerDetailView";

export const dynamic = "force-dynamic";

// Müşteri detay sayfası (Stitch "Müşteri & CRM Detay"): profil, randevular, finans, sözleşmeler, notlar ve aktivite.
export default async function CustomerPage({ params }: { params: Promise<{ tenantId: string; phone: string }> }) {
  const { tenantId, phone } = await params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/musteriler/${phone}`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (!role) notFound();
  const tenant = await getTenant(db, tenantId);
  if (!tenant || !tenant.sector || !isSectorKey(tenant.sector)) notFound();
  const scope = await scopeFor(db, tenantId, user.id, role);
  const detail = await getCustomerDetail(db, tenantId, phone, scope);
  if (!detail) notFound();
  const isOwner = role === "owner";
  const perms = await permsFor(db, tenantId, user.id, role);
  const plan = await getInstallmentPlan(db, tenantId, phone, scope);
  const [modules, account, contracts, services, staff] = await Promise.all([
    getModules(db, tenantId), getCustomerAccount(db, tenantId, phone, scope), listCustomerContracts(db, tenantId, phone, scope),
    listServices(db, tenantId), listStaff(db, tenantId),
  ]);
  const products = modules.products ? await listProducts(db, tenantId) : null;
  // Toplam ödeme (kasaya bu müşteri adına giren) yalnızca sahip ve kasa yetkili personel için.
  const lifetime = perms.finance
    ? Number((await withTenant(db, tenantId, (tx) => tx.query<{ t: string }>("SELECT COALESCE(sum(amount_tl), 0)::text AS t FROM ledger_entries WHERE kind = 'gelir' AND customer_phone = $1", [phone]))).rows[0].t)
    : null;
  const staffNames = Object.fromEntries(staff.map((s) => [s.id, s.name]));
  // Paket kapsamı: sıradaki randevunun (yoksa iptal edilmemiş en son randevunun) hizmeti. Ekip: iptal edilmemiş randevulardaki personel.
  const live = detail.history.filter((h) => h.status !== "iptal");
  const upcoming = live.filter((h) => h.status === "onaylandi" && new Date(h.startsAt).getTime() > Date.now()).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const focus = upcoming[0] ?? live[0] ?? null;
  const svc = focus ? services.find((x) => x.name === focus.serviceName) : undefined;
  const pkg = focus ? {
    name: focus.serviceName, upcoming: upcoming.length > 0, priceTl: svc?.priceTl ?? null,
    features: svc?.features ?? [], deliverables: svc?.deliverables ?? [],
  } : null;
  const teamIds = [...new Set([...upcoming, ...live].map((h) => h.staffId).filter((x): x is string => Boolean(x)))];
  const team = teamIds.map((id) => staff.find((x) => x.id === id)).filter(Boolean).map((x) => ({ name: x!.name, role: x!.role, color: x!.color, photo: x!.photo, online: x!.online }));
  const payAccount = await getPayAccount(db, tenantId);
  // Düğün salonu: müşterinin seanslı takvimdeki teklif ve rezervasyonları (yalnızca tüm kayıtları gören üyeler için).
  const venue = scope.all && modules.venue_calendar && moduleAppliesTo("venue_calendar", tenant.sector)
    ? (await listCustomerReservations(db, tenantId, phone)).map((r) => ({ id: r.id, date: r.date, slot: r.slot, hallName: r.hallName, stage: r.stage, status: r.status, contractNo: r.contractNo, packageName: r.packageName, eventType: r.eventType, guestCount: r.guestCount, priceTl: r.priceTl, paidTl: r.paidTl, balanceTl: r.balanceTl }))
    : null;

  return (
    <PanelShell tenantId={tenantId} tenantName={tenant.name} sectorLabel={SECTORS[tenant.sector].label} current="musteriler" modules={modules} role={role}
      publicHref={`/randevu/${tenant.sector}/${tenantId}`} title={detail.name || "Müşteri"} hideTitle>
      <CustomerDetailView
        tenantId={tenantId}
        detail={detail}
        account={account ?? { balanceTl: 0, open: [], sales: [], payments: [] }}
        contracts={contracts ?? []}
        lifetime={lifetime}
        isOwner={isOwner}
        notes={modules.notes}
        staffNames={staffNames}
        services={services.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, priceTl: s.priceTl }))}
        products={products}
        maskPhones={perms.hidePhones}
        plan={plan}
        canPlan={perms.finance}
        pkg={pkg}
        team={team}
        payAccount={payAccount.iban ? payAccount : null}
        venue={venue}
      />
    </PanelShell>
  );
}
