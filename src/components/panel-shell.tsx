import Link from "next/link";
import { cookies } from "next/headers";
import { currentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { getTenant } from "@/lib/service";
import { moduleAppliesTo } from "@/lib/module-catalog";
import { AccountMenu, type AccountLink } from "@/components/account-menu";
import { NotificationBell } from "@/components/notification-bell";
import { BrandMark } from "@/components/brand-mark";
import { LogoutButton } from "@/components/logout-button";
import { PanelIcon } from "@/components/panel-icons";
import { PanelNav, type NavGroup, type NavItem, type QuickAction } from "@/components/panel-nav";
import { activeAnnouncements } from "@/lib/admin-content";
import { permsFor } from "@/lib/staff-perms";

const APP_VERSION = "1.0";
// Mobil üst çubukta gösterilen kısa sayfa adları.
const MOBILE_TITLE: Partial<Record<string, string>> = {
  randevular: "Takvim", musteriler: "Müşterilerim", hizmetler: "Hizmetler & Paketler", personel: "Personel", kasa: "Kasa & Finans",
  raporlar: "Raporlar", ayarlar: "Ayarlar", "isletme-profili": "İşletme profili", destek: "Destek",
};

type Key = "ozet" | "randevular" | "musteriler" | "hizmetler" | "personel" | "istatistikler" | "kasa" | "ayarlar" | "isletme-profili" | "teslim" | "takvim" | "salon-paketleri" | "sozlesmeler" | "sozlesme-olustur" | "sablonlarim" | "imza-takibi" | "sozlesme-ayarlari" | "teklifler" | "tedarikci" | "paylasim" | "etkinlikler" | "gelin" | "sozlesme-sablonlari" | "raporlar" | "albumler" | "destek";

// İşletme paneli çerçevesi: masaüstünde sol menü, mobilde üst çubuk ve alt gezinme.
export async function PanelShell({ tenantId, tenantName, sectorLabel, current, publicHref, role, modules, title, hideTitle, children }: {
  tenantId: string;
  tenantName: string;
  sectorLabel: string | null;
  current: Key;
  publicHref: string | null;
  role?: string;
  modules?: Record<string, boolean>;
  title: string;
  hideTitle?: boolean;
  children: React.ReactNode;
}) {
  const isOwner = role === "owner";
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = token ? await currentUser(getDb(), token) : null;
  const accountLinks: AccountLink[] = [
    ...(isOwner ? [{ label: "İşletme profili", href: `/panel/${tenantId}/isletme-profili` }] : []),
    { label: "İşletme ayarları", href: `/panel/${tenantId}/ayarlar` },
    { label: "Şifre değiştir", href: `/panel/${tenantId}/ayarlar#sifre` },
  ];
  // Kasa ve raporlar: sahip ya da kasa yetkisi açık personel.
  const perms = user ? await permsFor(getDb(), tenantId, user.id, role) : null;
  const finance = Boolean(perms?.finance);
  const enabled = (key: Key) => {
    if (key === "istatistikler" || key === "raporlar") return modules?.stats !== false;
    if (key === "kasa") return modules?.ledger !== false;
    return true;
  };
  const item = (key: Key, label: string, icon: string, ownerOnly = false): NavItem | null =>
    (ownerOnly && !isOwner) || !enabled(key) ? null : { key, label, icon, href: `/panel/${tenantId}/${key}` };
  const groups: NavGroup[] = [
    { title: "Genel", items: [{ key: "ozet", label: "Özet", icon: "home", href: `/panel/${tenantId}` }] },
    { title: "Yönetim", items: [item("isletme-profili", "İşletme profili", "store", true), item("ayarlar", "İşletme ayarları", "gear"), item("sozlesme-sablonlari", "Sözleşme şablonları", "doc", true)].filter(Boolean) as NavItem[] },
    {
      title: "Randevu sistemi",
      items: [
        item("randevular", "Randevular", "calendar"),
        item("musteriler", "Müşterilerim", "users"),
        item("hizmetler", "Hizmetler", "scissors"),
        item("personel", "Personel", "user"),
        finance ? item("raporlar", "Raporlar", "chart") : null,
        finance ? item("kasa", "Gelir / Gider", "wallet") : null,
      ].filter(Boolean) as NavItem[],
    },
  ];
  // İşletme türüne özel modüller: yalnızca sektörde görünen ve açık olanlar.
  const tenant = await getTenant(getDb(), tenantId);
  // Düğün salonu sözleşme yönetimi: sahip ve kasa yetkili personel; şablon ve ayarlar yalnızca sahip.
  const salonContracts = moduleAppliesTo("venue_contracts", tenant?.sector) && modules?.venue_contracts !== false;
  if (salonContracts) {
    // Basit sözleşme şablonları bu işletmede sözleşme modülüyle değişir.
    groups[1].items = groups[1].items.filter((x) => x.key !== "sozlesme-sablonlari");
    if (finance) {
      const c = (key: Key, label: string, icon: string, path: string): NavItem => ({ key, label, icon, href: `/panel/${tenantId}/${path}` });
      groups.push({ title: "Sözleşmeler", items: [
        c("sozlesmeler", "Sözleşmeler", "doc", "sozlesmeler"),
        c("sozlesme-olustur", "Sözleşme oluştur", "doc", "sozlesmeler/yeni"),
        ...(isOwner ? [c("sablonlarim", "Şablonlarım", "doc", "sablonlarim")] : []),
        c("imza-takibi", "İmza takibi", "users", "imza-takibi"),
        ...(isOwner ? [c("sozlesme-ayarlari", "Sözleşme ayarları", "gear", "sozlesme-ayarlari")] : []),
      ] });
    }
  }
  const sectorItems: NavItem[] = [];
  const tools: Array<{ mod: "photo_delivery" | "albums" | "venue_calendar" | "venue_inquiries" | "venue_suppliers" | "venue_share" | "org_events" | "bridal_files"; key: Key; label: string; icon: string; path: string }> = [
    { mod: "bridal_files", key: "gelin", label: "Gelin dosyaları", icon: "users", path: "gelin" },
    { mod: "org_events", key: "etkinlikler", label: "Etkinlikler", icon: "calendar", path: "etkinlikler" },
    { mod: "photo_delivery", key: "teslim", label: "Fotoğraf teslimi", icon: "camera", path: "teslim" },
    { mod: "albums", key: "albumler", label: "Albümler", icon: "camera", path: "albumler" },
    { mod: "venue_calendar", key: "takvim", label: "Seanslı takvim", icon: "calendar", path: "takvim" },
    { mod: "venue_calendar", key: "salon-paketleri", label: "Paket ve menü", icon: "store", path: "salon-paketleri" },
    { mod: "venue_inquiries", key: "teklifler", label: "Teklif talepleri", icon: "users", path: "teklifler" },
    { mod: "venue_suppliers", key: "tedarikci", label: "Tedarikçiler", icon: "store", path: "tedarikci" },
    { mod: "venue_share", key: "paylasim", label: "Paylaşım linkleri", icon: "link", path: "paylasim" },
  ];
  for (const t of tools) {
    if (moduleAppliesTo(t.mod, tenant?.sector) && modules?.[t.mod] !== false) {
      sectorItems.push({ key: t.key, label: t.label, icon: t.icon, href: `/panel/${tenantId}/${t.path}` });
    }
  }
  if (sectorItems.length) groups.push({ title: "Sektör araçları", items: sectorItems });
  groups.push({ title: "Diğer", items: [
    ...(publicHref ? [{ key: "public", label: "Müşteri sayfası", href: publicHref, icon: "link", external: true }] : []),
    { key: "destek", label: "Destek", href: `/panel/${tenantId}/destek`, icon: "users" },
  ] });
  // Yönetici duyuruları ve firma onay durumu (onay bekleyen / askıya alınan firma sitede listelenmez).
  const anns = await activeAnnouncements(getDb(), tenant?.sector ?? null);
  const approval = tenant?.approvalStatus ?? "approved";
  const approvalNote = approval !== "approved" ? (await getDb().transaction((tx) => tx.query<{ n: string }>("SELECT approval_note AS n FROM tenants WHERE id = $1", [tenantId]))).rows[0]?.n ?? "" : "";
  // Mobil alt menü: kısa etiketler (Özet, Randevular, Müşteriler, Kasa) + Menü.
  const SHORT: Partial<Record<Key, string>> = { musteriler: "Müşteriler", kasa: "Kasa" };
  const quick = [groups[0].items[0], ...(["randevular", "musteriler", "kasa"] as Key[])
    .map((k) => groups[2].items.find((i) => i.key === k))
    .filter(Boolean)
    .map((i) => ({ ...i!, label: SHORT[i!.key as Key] ?? i!.label })) as NavItem[]];
  // Mobil "+" hızlı işlem menüsü. Sayfalar ilgili formu adres parametresiyle açar.
  const base = `/panel/${tenantId}`;
  const ledger = finance && enabled("kasa");
  const actions: QuickAction[] = [
    { key: "randevu", label: "Yeni Randevu", hint: "Takvimden saat seç ve kaydet", icon: "calplus", href: `${base}/randevular?yeni=1` },
    { key: "musteri", label: "Yeni Müşteri", hint: "Hızlı profil ve iletişim kaydı", icon: "userplus", href: `${base}/musteriler?ekle=1` },
    ...(ledger ? [{ key: "kasa", label: "Gelir / Gider Ekle", hint: "Kasa tahsilatı veya harcama", icon: "wallet", href: `${base}/kasa?ekle=gelir` }] : []),
  ];

  return (
    <div className="pn-app">
      <aside className="pn-side" aria-label="Panel menüsü">
        <Link className="pn-brand" href="/randevu">
          <span className="pn-brand__mark"><BrandMark size={22} /></span>
          <span className="pn-brand__text"><strong>Weliste</strong><small>İşletme yönetimi</small></span>
        </Link>
        <Link className="pn-tenant" href={`/panel/${tenantId}/isletme-profili`} title="İşletme profili">
          <span className="pn-tenant__avatar" aria-hidden="true">{tenantName.trim().charAt(0).toLocaleUpperCase("tr-TR") || "W"}</span>
          <span className="pn-tenant__text">
            <strong>{tenantName}</strong>
            <span>{sectorLabel ?? "Randevu"}</span>
          </span>
        </Link>
        <nav style={{ display: "grid", gap: 14 }}>
          {groups.map((g) => (
            <section key={g.title}>
              <p className="pn-group-title">{g.title}</p>
              {g.items.map((i) =>
                i.external ? (
                  <Link key={i.key} href={i.href} className="pn-link" target="_blank" rel="noopener noreferrer"><PanelIcon name={i.icon} /><span>{i.label}</span></Link>
                ) : (
                  <Link key={i.key} href={i.href} className="pn-link" aria-current={current === i.key ? "page" : undefined}><PanelIcon name={i.icon} /><span>{i.label}</span></Link>
                ),
              )}
            </section>
          ))}
        </nav>
        <div className="pn-foot"><LogoutButton /><span className="pn-version">v{APP_VERSION}</span></div>
      </aside>

      <div className="pn-content">
        <header className="pn-topbar">
          <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
            {/* Mobil üst çubuk: Özet'te marka, diğer sayfalarda sayfa adı (Stitch mobil ekranları). */}
            {current === "ozet"
              ? <Link className="brand pn-m-only" href="/randevu"><BrandMark size={24} />Weliste</Link>
              : <span className="pn-mtitle pn-m-only">{MOBILE_TITLE[current] ?? title}</span>}
            <nav className="pn-crumb" aria-label="Konum">
              <Link href={`/panel/${tenantId}`}>{tenantName}</Link>
              <span aria-hidden="true">/</span>
              <strong aria-current="page">{title}</strong>
            </nav>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            <NotificationBell tenantId={tenantId} />
            {user && <AccountMenu email={user.email} links={accountLinks} />}
          </div>
        </header>
        <main id="icerik" className="pn-main">
          {(approval !== "approved" || anns.length > 0 || user?.mustChangePassword) && (
            <div className="ann-wrap">
              {user?.mustChangePassword && <div className="ann ann--warning" role="alert"><strong>Geçici şifreyle giriş yaptınız</strong><p>Hesabınızın güvenliği için şifrenizi şimdi değiştirin. <Link href={`/panel/${tenantId}/ayarlar#sifre`}>Şifreyi değiştir →</Link></p></div>}
              {approval === "pending" && <div className="ann ann--warning" role="status"><strong>İşletmeniz onay bekliyor</strong><p>Panelinizi kullanabilirsiniz; Weliste ekibi firmanızı onayladıktan sonra profiliniz sitede listelenir ve müşteriler randevu alabilir.</p></div>}
              {(approval === "suspended" || approval === "rejected") && <div className="ann ann--warning" role="alert"><strong>{approval === "suspended" ? "İşletmeniz askıya alındı" : "İşletme başvurunuz onaylanmadı"}</strong><p>{approvalNote || "Profiliniz sitede listelenmiyor."} Ayrıntı için Destek sayfasından bize yazın.</p></div>}
              {anns.map((a) => <div key={a.id} className={`ann ann--${a.level}`}><strong>{a.title}</strong>{a.body && <p>{a.body}</p>}</div>)}
            </div>
          )}
          {!hideTitle && <h1 style={{ margin: 0 }}>{title}</h1>}
          {children}
        </main>
      </div>

      <PanelNav groups={groups} current={current} quick={quick} actions={actions} />
    </div>
  );
}
