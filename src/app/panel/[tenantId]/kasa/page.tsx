import { permsFor } from "@/lib/staff-perms";
import { getModules } from "@/lib/modules";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { listServices, listStaff } from "@/lib/workspace";
import { listProducts } from "@/lib/products";
import { listCustomers } from "@/lib/customers";
import { runDuePayroll } from "@/lib/payroll";
import { DONEMLER, ledgerWeek, listLedger, type Donem, type Sekme } from "@/lib/ledger";
import { isSectorKey, SECTORS } from "@/lib/sectors";
import { PanelShell } from "@/components/panel-shell";
import { KasaView } from "./KasaView";
import { getKasaOverview } from "@/lib/kasa-overview";

export const dynamic = "force-dynamic";

// Kasa: gelir ve gider defteri. Sahip ve kasa yetkisi açık personel görür.
export default async function KasaPage({ params, searchParams }: { params: Promise<{ tenantId: string }>; searchParams: Promise<{ sekme?: string; donem?: string; kategori?: string; q?: string; personel?: string; gun?: string }> }) {
  const { tenantId } = await params;
  const sp = await searchParams;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/kasa`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (!role) notFound();
  const perms = await permsFor(db, tenantId, user.id, role);
  if (!perms.finance) notFound();
  const tenant = await getTenant(db, tenantId);
  const modules = await getModules(db, tenantId);
  if (!modules.ledger) notFound();
  if (!tenant || !tenant.sector || !isSectorKey(tenant.sector)) notFound();

  // Vadesi gelen maaş ve prim ödemeleri kasaya yazılır (dönem başına bir kez).
  if (modules.payroll) await runDuePayroll(db, tenantId);
  const tabs: Sekme[] = perms.owner ? ["tumu", "gelir", "gider", "personel"] : ["tumu", "gelir", "gider"];
  const sekme = tabs.includes(sp.sekme as Sekme) ? (sp.sekme as Sekme) : "tumu";
  const donem = (DONEMLER as string[]).includes(sp.donem ?? "") ? (sp.donem as Donem) : "bugun";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const gun = sp.gun && /^\d{4}-\d{2}-\d{2}$/.test(sp.gun) ? sp.gun : "";
  const view = await listLedger(db, tenantId, { sekme, donem, gun: gun || undefined, category: sp.kategori, q: sp.q, personelId: perms.owner ? sp.personel : undefined });
  const week = await ledgerWeek(db, tenantId, gun || today);
  const staff = await listStaff(db, tenantId);
  const services = await listServices(db, tenantId);
  const products = modules.products ? await listProducts(db, tenantId) : [];
  const customers = (await listCustomers(db, tenantId)).map((c) => ({ phone: c.phone, name: c.name }));
  const overview = await getKasaOverview(db, tenantId);

  return (
    <PanelShell
      tenantId={tenantId}
      tenantName={tenant.name}
      sectorLabel={SECTORS[tenant.sector].label}
      current="kasa"
      modules={modules}
      role={role}
      publicHref={`/randevu/${tenant.sector}/${tenantId}`}
      title="Kasa"
      hideTitle
    >
      <KasaView tenantId={tenantId} view={view} overview={overview} sekme={sekme} donem={donem} kategori={sp.kategori ?? ""} q={sp.q ?? ""} staff={staff.map((s) => ({ id: s.id, name: s.name }))} services={services} products={products} customers={customers} personel={sp.personel ?? ""} isOwner={perms.owner} maskPhones={perms.hidePhones} gun={gun} today={today} week={week} />
    </PanelShell>
  );
}
