import { getDb } from "@/lib/db";
import { listAllReviews } from "@/lib/admin-platform";
import { ReviewsView } from "./ReviewsView";

export const dynamic = "force-dynamic";

// Yorumlar: tüm firmalara bırakılan yorumların denetimi ve moderasyonu.
export default async function ReviewsPage({ searchParams }: { searchParams: Promise<{ durum?: string }> }) {
  const reviews = await listAllReviews(getDb());
  const { durum } = await searchParams;
  return (
    <>
      <div className="adm-head"><div><h1>Yorumlar</h1><p>Müşterilerin firmalara bıraktığı yorumlar. Firmalar kendi yorumlarını onaylayabilir; burada platform adına gösterebilir, gizleyebilir veya silebilirsiniz.</p></div></div>
      <ReviewsView reviews={reviews} initial={durum ?? "all"} />
    </>
  );
}
