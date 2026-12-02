import { getDb } from "@/lib/db";
import { getSiteSettings } from "@/lib/site";
import { ThemeEditor } from "./ThemeEditor";
import { BrandEditor } from "./BrandEditor";

export const dynamic = "force-dynamic";

// Tema ve logo: masaüstü ve mobil logo, renk paleti, yazı tipleri, buton biçimi ve açık/koyu mod.
export default async function SitePage() {
  const s = await getSiteSettings(getDb());
  return (
    <>
      <div className="adm-head"><div><h1>Tema ve logo</h1><p>Sitenin masaüstü ve mobil logosu, renk paleti, yazı tipleri, buton biçimi ve açık/koyu mod. Değişiklikler tüm siteye ve panele uygulanır.</p></div></div>
      <BrandEditor brand={s.brand} />
      <ThemeEditor theme={s.theme} />
    </>
  );
}
