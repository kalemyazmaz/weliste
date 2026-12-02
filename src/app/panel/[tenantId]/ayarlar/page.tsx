import { getModules } from "@/lib/modules";
import { cookies, headers } from "next/headers";
import { getFeed } from "@/lib/calendar-feed";
import { listAppointments } from "@/lib/appointments";
import { scopeFor } from "@/lib/scope";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant, listAudit } from "@/lib/service";
import { getProfile, minToClock } from "@/lib/workspace";
import { listMembers } from "@/lib/members";
import { SettingsManager } from "./SettingsManager";
import { PayAccountForm } from "./PayAccountForm";
import { getPayAccount } from "@/lib/pay-account";
import { PanelShell } from "@/components/panel-shell";
import { SECTORS, type SectorKey } from "@/lib/sectors";

export const dynamic = "force-dynamic";

// İşletme ayarları: profil ve yayın, çalışma saatleri, ekip, hesap ve müşteri sayfası önizlemesi.
export default async function SettingsPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/ayarlar`)}`);

  const role = await membershipRole(db, user.id, tenantId);
  if (!role) notFound();
  const tenant = await getTenant(db, tenantId);
  const modules = await getModules(db, tenantId);
  if (!tenant || !tenant.sector) notFound();

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const scope = await scopeFor(db, tenantId, user.id, role);
  const [profile, members, feed, todays] = await Promise.all([getProfile(db, tenantId), listMembers(db, tenantId), getFeed(db, tenantId, user.id), listAppointments(db, tenantId, today, scope)]);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  const proto = (h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https")).split(",")[0].trim();
  const clock = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
  const preview = todays.filter((a) => a.status === "onaylandi" && new Date(a.endsAt).getTime() > Date.now()).slice(0, 2)
    .map((a) => ({ time: clock.format(new Date(a.startsAt)), title: `${a.customerName.split(" ")[0]} · ${a.serviceName}` }));
  const audit = role === "owner" ? (await listAudit(db, tenantId, 50)).map((a) => ({ id: String(a.id), action: String(a.action), target: a.target ? String(a.target) : null, actorId: a.actor_user_id ? String(a.actor_user_id) : null, createdAt: String(a.created_at) })) : [];
  const days = profile.dayHours.map((d) => ({
    on: d !== null,
    opensAt: minToClock(d?.open ?? profile.opensMin),
    closesAt: minToClock(d?.close ?? profile.closesMin),
  }));

  return (
    <PanelShell
      tenantId={tenantId}
      tenantName={tenant.name}
      sectorLabel={SECTORS[tenant.sector as SectorKey]?.label ?? null}
      current="ayarlar"
      modules={modules}
      role={role}
      publicHref={`/randevu/${tenant.sector}/${tenantId}`}
      title="Ayarlar"
    >
      <SettingsManager
        tenantId={tenantId}
        tenantName={tenant.name}
        sectorLabel={SECTORS[tenant.sector as SectorKey]?.label ?? null}
        userEmail={user.email}
        origin={`${proto}://${host}`}
        feed={feed}
        preview={preview}
        sector={tenant.sector}
        members={members}
        audit={audit}
        currentUserId={user.id}
        publicSrc={`/randevu/${tenant.sector}/${tenantId}`}
        isOwner={role === "owner"}
        modules={modules}
        profile={profile}
        days={days}
      />
      {role === "owner" && <PayAccountForm tenantId={tenantId} initial={await getPayAccount(db, tenantId)} />}
    </PanelShell>
  );
}
