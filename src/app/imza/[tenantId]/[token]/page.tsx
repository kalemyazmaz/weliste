import { getDb } from "@/lib/db";
import { getForSigning } from "@/lib/venue-contracts";
import { SignClient } from "./SignClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sözleşme imzası", robots: { index: false, follow: false } };

// Müşteri imza sayfası: hesap gerektirmez; yalnızca işletmenin oluşturduğu süreli bağlantı çalışır.
export default async function SignPage({ params }: { params: Promise<{ tenantId: string; token: string }> }) {
  const { tenantId, token } = await params;
  const data = await getForSigning(getDb(), tenantId, token);
  return (
    <main className="sgn">
      <header className="pv-top"><strong>{data?.businessName ?? "Weliste"}</strong><span>Sözleşme imzası</span></header>
      {data ? <SignClient tenantId={tenantId} token={token} data={data} /> : (
        <section className="sgn-empty">
          <h1>Bağlantı geçersiz</h1>
          <p>Bu imza bağlantısının süresi dolmuş, sözleşme zaten imzalanmış ya da bağlantı yenilenmiş olabilir. Lütfen işletmeyle iletişime geçin.</p>
        </section>
      )}
    </main>
  );
}
