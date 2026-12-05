import { getDb } from "@/lib/db";
import { getSiteImage } from "@/lib/site-images";

type Ctx = { params: Promise<{ id: string }> };

// Herkese açık site görseli. İçerik kimliğe bağlı ve değişmez; tarayıcı ve CDN bir yıl önbellekte tutar.
export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const img = await getSiteImage(getDb(), id);
  if (!img) return new Response("Bulunamadı", { status: 404 });
  return new Response(new Uint8Array(img.data), {
    headers: { "Content-Type": img.mime, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" },
  });
}
