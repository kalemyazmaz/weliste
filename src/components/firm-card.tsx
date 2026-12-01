import Link from "next/link";
import type { SectorCard } from "@/lib/booking-public";
import { SECTORS } from "@/lib/sectors";

const tl = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);
const INQUIRY = new Set(["dugun-salonu", "organizasyon"]);
const PIN = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>;

// Firma kartı (Stitch): kapak üzerinde rozet ve puan, konum ve sektör, olanak etiketleri, başlangıç fiyatı, Detaylar ve
// Teklif al / Randevu al. Kompakt kart: "Yeni eklendi" listesi için logo, ad, konum ve "Profili gör".
export function FirmCard({ c, compact = false, badge }: { c: SectorCard; compact?: boolean; badge?: string }) {
  const base = `/randevu/${c.sector}/${c.tenantId}`;
  const sector = SECTORS[c.sector]?.label ?? "";
  const chips = (c.amenities.length ? c.amenities : c.services).slice(0, 2);

  if (compact) {
    return (
      <li className="fc-mini fb-view">
        <div className="fc-mini__top">
          <span className="fc-mini__logo">{c.logo ? <img src={c.logo} alt="" /> /* eslint-disable-line @next/next/no-img-element */ : c.name[0]}</span>
          <span className="fc-new">{badge ?? "Yeni eklendi"}</span>
        </div>
        <Link href={base} className="fc-mini__name">{c.name}</Link>
        <span className="fc-mini__meta">{[c.city, sector].filter(Boolean).join(" · ")}</span>
        <span className="fc-mini__ok"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12l3 3 5-6" /></svg>{c.minPriceTl ? `${tl(c.minPriceTl)}'den başlayan paketler` : `${c.serviceCount} hizmet`}</span>
        <Link href={base} className="fc-mini__go">Profili gör <span aria-hidden="true">→</span></Link>
      </li>
    );
  }

  return (
    <li className="fb-view">
      <article className="fc fb-lift">
        <Link href={base} className="fc-media" tabIndex={-1} aria-hidden="true">
          {c.cover ? <img src={c.cover} alt="" /> /* eslint-disable-line @next/next/no-img-element */ : <span className="fc-media__ph">{c.name[0]}</span>}
          <span className="fc-badge">{badge ?? sector}</span>
          {c.rating.count > 0 && <span className="fc-rate"><svg width="12" height="12" viewBox="0 0 24 24" fill="#C89454" aria-hidden="true"><path d="m12 2 3 6.5 7 .8-5.2 4.8 1.4 7L12 17.7 5.8 21l1.4-7L2 9.3l7-.8z" /></svg>{c.rating.average.toFixed(1)} <small>({c.rating.count})</small><span className="sr-only"> puan</span></span>}
        </Link>
        <div className="fc-body">
          <div className="fc-loc"><span>{PIN}{c.city || "Konum belirtilmedi"}</span><span>{sector}</span></div>
          <Link href={base} className="fc-name">{c.name}</Link>
          {chips.length > 0 && <ul className="fc-chips" aria-label="Öne çıkanlar">{chips.map((t) => <li key={t}>{t}</li>)}</ul>}
          <div className="fc-price"><span>Başlangıç paketi</span><strong>{c.minPriceTl ? tl(c.minPriceTl) : "Fiyat için sorun"}</strong></div>
          <div className="fc-btns">
            <Link href={base} className="fc-btn">Detaylar</Link>
            <Link href={INQUIRY.has(c.sector) ? `${base}#teklif` : `${base}#randevu`} className="fc-btn is-primary">{INQUIRY.has(c.sector) ? "Teklif al" : "Randevu al"}</Link>
          </div>
        </div>
      </article>
    </li>
  );
}
