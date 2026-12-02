import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RandevuHeader } from "@/components/randevu-shell";
import { SiteFooter } from "@/components/site-footer";
import { CmsBody } from "@/components/cms-body";
import { LIGHT_PAGE } from "@/components/light-page";
import { getDb } from "@/lib/db";
import { getPublishedPage } from "@/lib/admin-content";
import { getSiteSettings } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const db = getDb();
  const [page, site] = await Promise.all([getPublishedPage(db, slug), getSiteSettings(db)]);
  return page ? { title: `${page.title} — ${site.brand.siteName}`, description: page.description || undefined } : {};
}

// Yönetim panelinden eklenen içerik sayfası.
export default async function CmsPageView({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await getPublishedPage(getDb(), slug);
  if (!page) notFound();
  return (
    <>
      <RandevuHeader />
      <main id="icerik" style={LIGHT_PAGE}>
        <article className="cms">
          <h1>{page.title}</h1>
          {page.description && <p className="cms-lead">{page.description}</p>}
          <CmsBody text={page.body} />
        </article>
      </main>
      <SiteFooter />
    </>
  );
}
