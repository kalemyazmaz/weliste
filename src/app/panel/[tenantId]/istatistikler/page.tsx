import { redirect } from "next/navigation";

// İstatistikler sayfası Raporlar'a taşındı.
export default async function StatsRedirect({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  redirect(`/panel/${tenantId}/raporlar`);
}
