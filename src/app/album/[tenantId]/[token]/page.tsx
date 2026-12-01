import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { getPublicAlbum } from "@/lib/albums";
import { AppError } from "@/lib/errors";
import { AlbumViewer } from "./AlbumViewer";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Albüm önizlemesi", robots: { index: false, follow: false } };

// Müşteri albüm önizlemesi: hesap gerektirmez; yalnızca işletmenin paylaştığı bağlantı çalışır.
export default async function AlbumPublicPage({ params }: { params: Promise<{ tenantId: string; token: string }> }) {
  const { tenantId, token } = await params;
  let data;
  try {
    data = await getPublicAlbum(getDb(), tenantId, token);
  } catch (err) {
    if (err instanceof AppError && err.status === 404) notFound();
    throw err;
  }
  return (
    <main className="av-main">
      <header className="pv-top"><strong>{data.firm}</strong><span>Albüm önizlemesi</span></header>
      <AlbumViewer tenantId={tenantId} token={token} data={data} />
    </main>
  );
}
