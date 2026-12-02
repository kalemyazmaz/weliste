import Link from "next/link";
import { getDb } from "@/lib/db";
import { getSiteSettings } from "@/lib/site";
import { GeneralForm } from "./GeneralForm";

export const dynamic = "force-dynamic";

// Genel sistem ayarları: iletişim, yeni kayıtlar, firma onayı, site duyuru bandı.
export default async function SettingsPage() {
  const s = await getSiteSettings(getDb());
  return (
    <>
      <div className="adm-head"><div><h1>Genel ayarlar</h1><p>Genel sistem ayarları. Tema ve logo için <Link href="/admin/site">Tema ve logo</Link>, içerik sayfaları için <Link href="/admin/sayfalar">Sayfalar</Link> bölümünü kullanın.</p></div></div>
      <GeneralForm general={s.general} />
    </>
  );
}
