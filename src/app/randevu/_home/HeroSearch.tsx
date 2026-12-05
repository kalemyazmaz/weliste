"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PROVINCES } from "@/lib/tr-locations";
import { BUDGETS } from "@/lib/budgets";
import { NearbyButton } from "./NearbyButton";

// Ana sayfa araması: kategori, il ve bütçe; sektör sayfasına filtreyle gider.
export function HeroSearch({ sectors }: { sectors: Array<{ key: string; label: string }> }) {
  const router = useRouter();
  const [sector, setSector] = useState(sectors[0]?.key ?? "dugun-salonu");
  const [il, setIl] = useState("");
  const [butce, setButce] = useState("");
  function go(e: React.FormEvent) {
    e.preventDefault();
    const q = new URLSearchParams({ ...(il ? { il } : {}), ...(butce ? { butce } : {}) }).toString();
    router.push(`/randevu/${sector}${q ? `?${q}` : ""}`);
  }
  return (
    <form className="hm-search" role="search" onSubmit={go}>
      <div className="hm-search__fields">
        <label className="hm-search__f"><span>Kategori</span>
          <select value={sector} onChange={(e) => setSector(e.target.value)}>{sectors.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
        </label>
        <label className="hm-search__f"><span>İl</span>
          <select value={il} onChange={(e) => setIl(e.target.value)}><option value="">Tüm Türkiye</option>{PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}</select>
        </label>
        <label className="hm-search__f"><span>Bütçe</span>
          <select value={butce} onChange={(e) => setButce(e.target.value)}>{BUDGETS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}</select>
        </label>
        <button type="submit" className="hm-search__btn"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>Firma ara</button>
      </div>
      <div className="hm-search__foot">
      <p className="hm-search__pop">Popüler: {sectors.slice(0, 3).map((s, i) => <span key={s.key}>{i > 0 && " · "}<a href={`/randevu/${s.key}`}>{s.label}</a></span>)}</p>
      <NearbyButton />
      </div>
    </form>
  );
}
