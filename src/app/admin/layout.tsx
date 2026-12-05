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
    { label: "Genel bakış", icon: "home", href: "/admin" },
    { label: "Raporlar", icon: "chart", href: "/admin/raporlar" },
    { label: "İşletmeler", icon: "store", badge: c.tenants, links: [
      { href: "/admin/isletmeler", label: "Firmalar ve onaylar", badge: c.tenants }, { href: "/admin/abonelikler", label: "Abonelikler" },
      { href: "/admin/kullanicilar", label: "Kullanıcılar" }, { href: "/admin/rezervasyonlar", label: "Rezervasyonlar" },
    ] },
    { label: "Gelir", icon: "wallet", links: [{ href: "/admin/odemeler", label: "Ödemeler" }, { href: "/admin/paketler", label: "Paketler" }, { href: "/admin/komisyonlar", label: "Komisyonlar" }, { href: "/admin/kampanyalar", label: "Kampanyalar" }] },
    { label: "İletişim", icon: "chat", badge: c.tickets + c.reviews, links: [
      { href: "/admin/destek", label: "Destek talepleri", badge: c.tickets }, { href: "/admin/yorumlar", label: "Yorumlar", badge: c.reviews }, { href: "/admin/bildirimler", label: "Duyurular" },
    ] },
    { label: "Site", icon: "layout", links: [{ href: "/randevu?duzenle=1", label: "Ana sayfa düzenleyici" }, { href: "/admin/profil-sablonu", label: "Profil sayfası düzenleyici" }, { href: "/admin/sayfalar", label: "Sayfalar" }, { href: "/admin/icerik", label: "Ön sayfa ve menüler" }, { href: "/admin/site", label: "Tema ve logo" }] },
    { label: "Sistem", icon: "gear", links: [{ href: "/admin/ayarlar", label: "Genel ayarlar" }, { href: "/admin/kategoriler", label: "Kategoriler" }, { href: "/admin/moduller", label: "Modüller" }, { href: "/admin/kayitlar", label: "İşlem kayıtları" }] },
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
