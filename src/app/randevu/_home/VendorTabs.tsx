"use client";

import { useState } from "react";
import Link from "next/link";
import type { SectorCard } from "@/lib/booking-public";

const tl = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);

// Öne çıkan firmalar: kategori sekmeleri ve hareketli kartlar.
export function VendorTabs({ cards, sectors, covers }: { cards: SectorCard[]; sectors: Array<{ key: string; label: string }>; covers: Record<string, string> }) {
  const present = sectors.filter((s) => cards.some((c) => c.sector === s.key));
  const [tab, setTab] = useState("all");
  const shown = (tab === "all" ? cards : cards.filter((c) => c.sector === tab)).slice(0, 6);
  const label = (k: string) => sectors.find((s) => s.key === k)?.label ?? "";
  return (
    <>
      <div className="hm-chips" role="tablist" aria-label="Kategori">
        <button type="button" role="tab" aria-selected={tab === "all"} onClick={() => setTab("all")}>Tümü</button>
        {present.map((s) => <button key={s.key} type="button" role="tab" aria-selected={tab === s.key} onClick={() => setTab(s.key)}>{s.label}</button>)}
      </div>
      <ul className="hm-vendors" key={tab}>
        {shown.map((c, i) => {
          const cover = c.cover ?? covers[c.sector] ?? null;
          const stars = Math.round(c.rating.average);
          return (
            <li key={c.tenantId} className="hm-vendor" style={{ ["--i" as string]: i }}>
              <Link href={`/randevu/${c.sector}/${c.tenantId}`} className="hm-vendor__link">
                <span className="hm-vendor__media">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {cover ? <img src={cover} alt="" loading="lazy" /> : <span className="hm-vendor__ph">{c.name.slice(0, 1)}</span>}
                  {c.minPriceTl !== null && <span className="hm-vendor__price">{tl(c.minPriceTl)}&apos;den</span>}
                  <span className="hm-vendor__cat">{label(c.sector)}</span>
                </span>
                <span className="hm-vendor__body">
                  <span className="hm-vendor__who">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {c.logo ? <img src={c.logo} alt="" className="hm-vendor__logo" /> : <span className="hm-vendor__logo hm-vendor__logo--ph" aria-hidden="true">{c.name.slice(0, 1)}</span>}
                    <span><b>{c.name}</b><small>{c.city}</small></span>
                  </span>
                  <span className="hm-vendor__meta">
                    {c.rating.count > 0
                      ? <span className="hm-stars" aria-label={`${c.rating.average} puan, ${c.rating.count} yorum`}>{"★★★★★".slice(0, stars)}<i>{"★★★★★".slice(stars)}</i> <b>{c.rating.average.toLocaleString("tr-TR")}</b> <small>({c.rating.count})</small></span>
                      : <small className="hm-new">Yeni firma</small>}
                  </span>
                  {c.description && <span className="hm-vendor__desc">{c.description}</span>}
                  {(c.amenities.length ? c.amenities : c.services).length > 0 && (
                    <span className="hm-tags">{(c.amenities.length ? c.amenities : c.services).slice(0, 3).map((t) => <span key={t}>{t}</span>)}</span>
                  )}
                  <span className="hm-vendor__cta">Firmayı incele <span aria-hidden="true">→</span></span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
