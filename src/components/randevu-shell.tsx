import { cookies } from "next/headers";
import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { AccountMenu, type AccountLink } from "@/components/account-menu";
import { currentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { userTenants } from "@/lib/service";
import { getSiteSettings } from "@/lib/site";
import { publicSectors } from "@/lib/admin-platform";

// Üst menü: sektör bağlantıları, yönetici ayarındaki ek bağlantılar ve vurgu düğmesi; sağda hesap alanı.
export async function RandevuHeader() {
  const db = getDb();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = token ? await currentUser(db, token) : null;
  const tenants = user ? await userTenants(db, user.id) : [];
  const [site, sectors] = await Promise.all([getSiteSettings(db), publicSectors(db)]);
  const h = site.header;
  const b = site.brand;
  const links: AccountLink[] = tenants.map((t) => ({ label: tenants.length > 1 ? `Panel: ${t.name}` : "Panelime git", href: `/panel/${t.id}` }));
  if (user?.isAdmin) links.push({ label: "Yönetim paneli", href: "/admin" });

  return (
    <>
    {site.general.maintenanceNote && <p className="site-notice" role="note">{site.general.maintenanceNote}</p>}
    <header className="site-header">
      <div className="container site-header__inner">
        <Link className="brand" href="/randevu" style={{ flexShrink: 0 }} aria-label={b.siteName}>
          {b.desktopLogo || b.mobileLogo ? (
            <>
              {b.desktopLogo && <img src={b.desktopLogo} alt="" className={`brand-logo brand-logo--d${b.mobileLogo ? " has-m" : ""}`} style={{ height: b.logoHeight }} />}
              {b.mobileLogo && <img src={b.mobileLogo} alt="" className="brand-logo brand-logo--m" style={{ height: Math.min(b.logoHeight, 40), ...(b.desktopLogo ? {} : { display: "block" }) }} />}
            </>
          ) : <BrandMark />}
          {(b.showName || !(b.desktopLogo || b.mobileLogo)) && <span>{b.siteName}</span>}
        </Link>
        <nav aria-label="Sektörler" className="site-header__actions site-header__sectors" style={{ flexWrap: "wrap", maxWidth: "100%", minWidth: 0 }}>
          {h.showSectorLinks && sectors.map((sc) => (
            <Link key={sc.key} href={`/randevu/${sc.key}`} className="btn btn--ghost btn--sm">{sc.label}</Link>
          ))}
          {h.links.map((l) => (
            <Link key={l.href + l.label} href={l.href} className="btn btn--ghost btn--sm">{l.label}</Link>
          ))}
        </nav>
        <Link href="/isletmeler" className="btn btn--primary btn--sm site-header__biz" style={{ flexShrink: 0 }}>İşletmeler için <span aria-hidden="true">→</span></Link>
        {user ? (
          <AccountMenu email={user.email} links={links} />
        ) : (
          <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            <Link href="/giris" className="btn btn--ghost btn--sm">Giriş yap</Link>
            {h.ctaLabel && h.ctaHref && <Link href={h.ctaHref} className="btn btn--primary btn--sm">{h.ctaLabel}</Link>}
          </div>
        )}
      </div>
    </header>
    </>
  );
}
