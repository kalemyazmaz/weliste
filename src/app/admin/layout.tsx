import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { requireAdmin } from "@/lib/admin";
import { withAdmin } from "@/lib/admin-audit";
import { AppError } from "@/lib/errors";
import { BrandMark } from "@/components/brand-mark";
import { LogoutButton } from "@/components/logout-button";
import { AdminFrame, type NavGroup } from "./AdminNav";

export const dynamic = "force-dynamic";

// Platform yönetim paneli çerçevesi. Yalnız yöneticiler görür; oturum yoksa girişe, yetki yoksa 404'e gider.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? null;
  const db = getDb();
  let email = "";
  try {
    email = (await requireAdmin(db, token)).email;
  } catch (err) {
    if (err instanceof AppError && err.status === 401) redirect(`/giris?next=${encodeURIComponent("/admin")}`);
    notFound();
  }
  const c = (await withAdmin(db, (tx) => tx.query<{ tenants: number; tickets: number; reviews: number }>(
    `SELECT (SELECT count(*)::int FROM tenants WHERE approval_status = 'pending') AS tenants,
            (SELECT count(*)::int FROM support_tickets WHERE status = 'open') AS tickets,
            (SELECT count(*)::int FROM reviews WHERE status = 'pending') AS reviews`,
  ))).rows[0];
  const groups: NavGroup[] = [
    { label: "Genel", links: [{ href: "/admin", label: "Genel bakış" }, { href: "/admin/raporlar", label: "Raporlar" }, { href: "/admin/kayitlar", label: "İşlem kayıtları" }] },
    { label: "Firmalar", links: [
      { href: "/admin/isletmeler", label: "İşletmeler", badge: c.tenants }, { href: "/admin/abonelikler", label: "Abonelikler" }, { href: "/admin/kullanicilar", label: "Kullanıcılar" },
      { href: "/admin/kategoriler", label: "Kategoriler" }, { href: "/admin/rezervasyonlar", label: "Rezervasyonlar" },
    ] },
    { label: "Gelir", links: [{ href: "/admin/odemeler", label: "Ödemeler" }, { href: "/admin/paketler", label: "Paketler" }, { href: "/admin/komisyonlar", label: "Komisyonlar" }, { href: "/admin/kampanyalar", label: "Kampanyalar" }] },
    { label: "Platform", links: [
      { href: "/admin/moduller", label: "Modüller" }, { href: "/admin/yorumlar", label: "Yorumlar", badge: c.reviews }, { href: "/admin/bildirimler", label: "Bildirimler" }, { href: "/admin/destek", label: "Destek", badge: c.tickets },
    ] },
    { label: "Site", links: [{ href: "/admin/ayarlar", label: "Genel ayarlar" }, { href: "/admin/site", label: "Tema ve logo" }, { href: "/admin/icerik", label: "Ön sayfa ve menüler" }, { href: "/admin/sayfalar", label: "Sayfalar" }] },
  ];
  return (
    <AdminFrame
      groups={groups}
      brand={<Link className="adm-brand" href="/admin"><BrandMark /><span>Weliste<small>Yönetim</small></span></Link>}
      footer={<div style={{ display: "grid", gap: 8 }}><span className="adm-muted" style={{ overflowWrap: "anywhere", padding: "0 8px" }}>{email}</span><LogoutButton /></div>}
    >
      {children}
    </AdminFrame>
  );
}
