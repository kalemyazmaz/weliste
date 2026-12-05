"use client";

import { useState } from "react";
import { SECTOR_KEYS, SECTORS } from "@/lib/sectors";
import { PROVINCES, districtsOf } from "@/lib/tr-locations";

// İşletme formu: yeni kayıtta sahip e-postası, paket ve onay durumu da sorulur; düzenlemede yalnız firma bilgileri.
export type TenantFormValue = { name: string; sector: string; city: string; district: string; ownerName: string; ownerEmail: string; plan: string; approvalStatus: "approved" | "pending" };

export function TenantForm({ initial, packages, isNew, busy, onSubmit, onCancel }: {
  initial: TenantFormValue; packages: Array<{ id: string; name: string }>; isNew: boolean; busy: boolean;
  onSubmit: (v: TenantFormValue) => void; onCancel: () => void;
}) {
  const [f, setF] = useState(initial);
  const set = (p: Partial<TenantFormValue>) => setF((x) => ({ ...x, ...p }));
  return (
    <form className="adm-card adm-form" onSubmit={(e) => { e.preventDefault(); onSubmit(f); }}>
      <h2 style={{ margin: 0, fontSize: "1.05rem" }}>{isNew ? "Yeni işletme" : "İşletme bilgilerini düzenle"}</h2>
      <div className="row">
        <label className="adm-field">İşletme adı<input required minLength={2} maxLength={120} value={f.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label className="adm-field">Kategori<select required value={f.sector} onChange={(e) => set({ sector: e.target.value })}>
          <option value="" disabled>Seçin</option>
          {SECTOR_KEYS.map((k) => <option key={k} value={k}>{SECTORS[k].label}</option>)}
        </select></label>
        <label className="adm-field">Firma yetkilisi<input required minLength={3} maxLength={120} value={f.ownerName} onChange={(e) => set({ ownerName: e.target.value })} placeholder="Ad soyad" /></label>
      </div>
      <div className="row">
        <label className="adm-field">İl<select required value={f.city} onChange={(e) => set({ city: e.target.value, district: "" })}>
          <option value="" disabled>Seçin</option>
          {PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}
        </select></label>
        <label className="adm-field">İlçe<select required value={f.district} disabled={!f.city} onChange={(e) => set({ district: e.target.value })}>
          <option value="" disabled>{f.city ? "Seçin" : "Önce il seçin"}</option>
          {districtsOf(f.city).map((d) => <option key={d} value={d}>{d}</option>)}
        </select></label>
      </div>
      {isNew && (
        <div className="row">
          <label className="adm-field">Sahip e-postası (giriş hesabı)<input type="email" required maxLength={254} value={f.ownerEmail} onChange={(e) => set({ ownerEmail: e.target.value })} placeholder="ornek@firma.com" /></label>
          <label className="adm-field">Paket<select value={f.plan} onChange={(e) => set({ plan: e.target.value })}>{packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="adm-field">Durum<select value={f.approvalStatus} onChange={(e) => set({ approvalStatus: e.target.value as TenantFormValue["approvalStatus"] })}>
            <option value="approved">Onaylı (hemen yayına alınabilir)</option><option value="pending">Onay bekliyor</option>
          </select></label>
        </div>
      )}
      {isNew && <p className="adm-muted" style={{ margin: 0 }}>Bu e-postayla hesap yoksa geçici şifreyle yeni hesap açılır ve şifre size bir kez gösterilir. Hesap varsa işletmeye sahip olarak bağlanır; şifresi değişmez.</p>}
      <div className="acts" style={{ justifyContent: "flex-start" }}>
        <button className="adm-btn adm-btn--lg adm-btn--primary" disabled={busy}>{busy ? "Kaydediliyor…" : isNew ? "İşletmeyi oluştur" : "Kaydet"}</button>
        <button type="button" className="adm-btn adm-btn--lg" onClick={onCancel}>Vazgeç</button>
      </div>
    </form>
  );
}
