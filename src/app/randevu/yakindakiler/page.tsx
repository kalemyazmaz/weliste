import Link from "next/link";
import { RandevuHeader } from "@/components/randevu-shell";
import { SiteFooter } from "@/components/site-footer";
import { getDb } from "@/lib/db";
import { publicSectors } from "@/lib/admin-platform";
import { listNearby } from "@/lib/home-data";
import { PROVINCES } from "@/lib/tr-locations";
import { SECTOR_PHOTO } from "@/lib/sector-photos";
import { NearbyButton } from "../_home/NearbyButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Yakınınızdaki düğün firmaları" };

const tl = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);

// Yakındaki firmalar: seçilen (ya da konumdan bulunan) ilin merkezine uzaklığa göre; aynı ildekiler önce.
export default async function NearbyPage({ searchParams }: { searchParams: Promise<{ il?: string; kategori?: string }> }) {
  const sp = await searchParams;
  const db = getDb();
  const sectors = await publicSectors(db);
  const il = sp.il && PROVINCES.includes(sp.il) ? sp.il : "";
  const kategori = sectors.some((s) => s.key === sp.kategori) ? sp.kategori! : "";
  const cards = il ? await listNearby(db, il, sectors.map((s) => s.key), kategori || null) : [];
  const same = cards.filter((c) => c.km === 0);
  const near = cards.filter((c) => c.km > 0);
  const label = (k: string) => sectors.find((s) => s.key === k)?.label ?? "";

  const Card = ({ c }: { c: (typeof cards)[number] }) => {
    const cover = c.cover ?? SECTOR_PHOTO[c.sector]?.src ?? null;
    return (
      <li className="hm-vendor">
        <Link href={`/randevu/${c.sector}/${c.tenantId}`} className="hm-vendor__link">
          <span className="hm-vendor__media">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {cover ? <img src={cover} alt="" loading="lazy" /> : <span className="hm-vendor__ph">{c.name.slice(0, 1)}</span>}
            <span className="hm-vendor__price">{c.km === 0 ? "Bulunduğunuz ilde" : `~${c.km.toLocaleString("tr-TR")} km`}</span>
            <span className="hm-vendor__cat">{label(c.sector)}</span>
          </span>
          <span className="hm-vendor__body">
            <span className="hm-vendor__who">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {c.logo ? <img src={c.logo} alt="" className="hm-vendor__logo" /> : <span className="hm-vendor__logo hm-vendor__logo--ph" aria-hidden="true">{c.name.slice(0, 1)}</span>}
              <span><b>{c.name}</b><small>{c.province}</small></span>
            </span>
            <span className="hm-vendor__meta">{c.rating.count > 0 ? <span className="hm-stars">★ <b>{c.rating.average.toLocaleString("tr-TR")}</b> <small>({c.rating.count} yorum)</small></span> : <small className="hm-new">Yeni firma</small>}{c.minPriceTl !== null && <small className="hm-muted"> · {tl(c.minPriceTl)}&apos;den başlayan</small>}</span>
            {c.description && <span className="hm-vendor__desc">{c.description}</span>}
            <span className="hm-vendor__cta">Firmayı incele <span aria-hidden="true">→</span></span>
          </span>
        </Link>
      </li>
    );
  };

  return (
    <>
      <RandevuHeader />
      <main id="icerik" className="hm">
        <section className="hm-near-hero">
          <div className="container hm-stack">
            <div>
              <p className="hm-eyebrow">Yakınınızdakiler</p>
              <h1 className="hm-h2">{il ? <>{il} ve <em>çevresindeki firmalar</em></> : <>Yakınınızdaki <em>düğün firmaları</em></>}</h1>
            </div>
            <form method="get" className="sf-filter" aria-label="Konum">
              <label>İl<select name="il" defaultValue={il}><option value="" disabled>İl seçin</option>{PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
              <label>Kategori<select name="kategori" defaultValue={kategori}><option value="">Tümü</option>{sectors.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
              <button type="submit">Göster</button>
              <NearbyButton sector={kategori || undefined} />
              {il && <span>{cards.length} firma · il merkezine uzaklığa göre</span>}
            </form>
            {!il && <p className="hm-lead">&quot;Yakınımdaki firmaları gör&quot; düğmesine basın ya da ilinizi seçin. Konumunuz yalnızca tarayıcınızda en yakın ili bulmak için kullanılır; kaydedilmez ve sunucuya gönderilmez.</p>}
          </div>
        </section>
        {il && (
          <section className="hm-sec hm-sec--tight">
            <div className="container hm-stack">
              {sectors.length > 1 && (
                <div className="hm-chips">
                  <Link href={`/randevu/yakindakiler?${new URLSearchParams({ il })}`} className={!kategori ? "is-on" : ""}>Tümü</Link>
                  {sectors.map((s) => <Link key={s.key} href={`/randevu/yakindakiler?${new URLSearchParams({ il, kategori: s.key })}`} className={kategori === s.key ? "is-on" : ""}>{s.label}</Link>)}
                </div>
              )}
              {cards.length === 0 && <p className="hm-lead">Bu bölgede henüz yayında firma yok.</p>}
              {same.length > 0 && <><h2 className="hm-near-h">{il} ilindeki firmalar <small>{same.length}</small></h2><ul className="hm-vendors">{same.map((c) => <Card key={c.tenantId} c={c} />)}</ul></>}
              {near.length > 0 && <><h2 className="hm-near-h">Yakın illerdeki firmalar <small>{near.length}</small></h2><ul className="hm-vendors">{near.map((c) => <Card key={c.tenantId} c={c} />)}</ul></>}
              <p className="hm-muted">Mesafeler il merkezleri arasındaki kuş uçuşu yaklaşık mesafedir.</p>
            </div>
          </section>
        )}
        <SiteFooter />
      </main>
    </>
  );
}
