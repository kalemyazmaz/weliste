"use client";

import { useState } from "react";
import type { SectorSetting } from "@/lib/admin-platform";
import { Msg, useAdmin } from "../admin-client";

export function SectorEditor({ sectors }: { sectors: SectorSetting[] }) {
  const { busy, msg, run } = useAdmin();
  const [rows, setRows] = useState(sectors);
  const set = (k: string, p: Partial<SectorSetting>) => setRows(rows.map((r) => (r.key === k ? { ...r, ...p } : r)));
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <Msg msg={msg} />
      <div className="adm-grid2">
        {rows.map((s) => (
          <form key={s.key} className="adm-card adm-form" onSubmit={(e) => { e.preventDefault(); void run(s.key, `/api/admin/sectors/${s.key}`, "PATCH", s, `${s.label} kaydedildi.`); }}>
            <header><h2>{s.label}</h2><span className={`adm-pill ${s.active ? "adm-pill--ok" : "adm-pill--bad"}`}>{s.active ? "Aktif" : "Pasif"}</span></header>
            <p className="adm-muted" style={{ margin: 0 }}>Adres: /randevu/{s.key} · {s.tenantCount} firma · {s.listedCount} yayında</p>
            <div className="row">
              <label className="adm-field">Ad<input value={s.label} maxLength={60} required onChange={(e) => set(s.key, { label: e.target.value })} /></label>
              <label className="adm-field">Liste başlığı<input value={s.listingNoun} maxLength={60} required onChange={(e) => set(s.key, { listingNoun: e.target.value })} /></label>
            </div>
            <label className="adm-field">Açıklama<textarea value={s.intro} maxLength={300} onChange={(e) => set(s.key, { intro: e.target.value })} /></label>
            <div className="row" style={{ alignItems: "end" }}>
              <label className="adm-field">Sıra<input type="number" min={0} max={99} value={s.sort} onChange={(e) => set(s.key, { sort: Number(e.target.value) })} /></label>
              <label className="adm-check"><input type="checkbox" checked={s.active} onChange={(e) => set(s.key, { active: e.target.checked })} />Sitede göster</label>
            </div>
            <div><button className="adm-btn adm-btn--primary" disabled={busy === s.key}>{busy === s.key ? "Kaydediliyor…" : "Kaydet"}</button></div>
          </form>
        ))}
      </div>
    </div>
  );
}
