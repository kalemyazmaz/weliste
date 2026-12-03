import { redirect } from "next/navigation";

// Sözleşme oluşturma, Sözleşmeler sayfasına taşındı; eski bağlantılar oraya yönlendirilir.
export default async function NewContractRedirect({ params, searchParams }: { params: Promise<{ tenantId: string }>; searchParams: Promise<{ rezervasyon?: string }> }) {
  const { tenantId } = await params;
  const { rezervasyon } = await searchParams;
  redirect(`/panel/${tenantId}/sozlesmeler?${rezervasyon ? `rezervasyon=${encodeURIComponent(rezervasyon)}` : "yeni=1"}`);
}
