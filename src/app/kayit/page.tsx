import Link from "next/link";
import { AuthPage } from "@/components/auth-ui";
import { SignupForm } from "@/components/auth-forms";
import { getDb } from "@/lib/db";
import { getSiteSettings } from "@/lib/site";
import { publicSectors } from "@/lib/admin-platform";

export const dynamic = "force-dynamic";

export default async function KayitPage() {
  const db = getDb();
  const [site, sectors] = await Promise.all([getSiteSettings(db), publicSectors(db)]);
  return (
    <AuthPage
      eyebrow="Ücretsiz başlayın"
      title="Hesap oluşturun"
      lead={site.general.requireApproval ? "İşletmeniz için birkaç dakikada panel açın. Firmanız onaylandıktan sonra sitede listelenir." : "İşletmeniz için birkaç dakikada panel açın."}
      footer={<>Zaten hesabınız var mı? <Link href="/giris"><b>Giriş yapın</b></Link></>}
    >
      {site.general.signupsOpen ? <SignupForm sectors={sectors.map((x) => ({ key: x.key, label: x.label }))} /> : <p className="card" role="status" style={{ margin: 0 }}>Yeni işletme kayıtları şu an kapalı. Lütfen daha sonra tekrar deneyin.</p>}
    </AuthPage>
  );
}
