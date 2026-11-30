import { getDb } from "@/lib/db";
import { feedIcs } from "@/lib/calendar-feed";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ tenantId: string; token: string }> };

// Takvim aboneliği (iCal). Oturum gerekmez; gizli bağlantı yetki yerine geçer. Adres .ics ile de çağrılabilir.
export async function GET(_req: Request, ctx: Ctx) {
  const { tenantId, token } = await ctx.params;
  const clean = token.replace(/\.ics$/, "");
  try {
    const ics = /^[a-z0-9-]{1,80}$/i.test(tenantId) ? await feedIcs(getDb(), tenantId, clean) : null;
    if (!ics) return new Response("Takvim bağlantısı geçersiz veya kapatılmış.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    return new Response(ics, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="weliste.ics"',
        "Cache-Control": "private, max-age=300",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch (err) {
    console.error(err);
    return new Response("Takvim şu anda alınamıyor.", { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}
