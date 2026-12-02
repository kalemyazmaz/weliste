"use client";

import { useState } from "react";
import type { GeneralSettings } from "@/lib/site-defaults";
import { Msg, useAdmin } from "../admin-client";

export function GeneralForm({ general }: { general: GeneralSettings }) {
  const { busy, msg, run } = useAdmin();
  const [g, setG] = useState(general);
  return (
    <form className="adm-card adm-form" style={{ maxWidth: 760 }} onSubmit={(e) => { e.preventDefault(); void run("g", "/api/admin/settings/general", "PUT", g, "Genel ayarlar kaydedildi."); }}>
      <h2 style={{ margin: 0, fontSize: "1.05rem" }}>İletişim</h2>
      <div className="row">
        <label className="adm-field">Destek e-postası<input type="email" maxLength={120} value={g.contactEmail} onChange={(e) => setG({ ...g, contactEmail: e.target.value })} placeholder="destek@ornek.com" /></label>
        <label className="adm-field">Destek telefonu<input maxLength={30} value={g.contactPhone} onChange={(e) => setG({ ...g, contactPhone: e.target.value })} placeholder="0850 …" /></label>
      </div>
      <p className="adm-muted" style={{ margin: 0 }}>İşletme panelindeki Destek sayfasında gösterilir.</p>
      <h2 style={{ margin: "8px 0 0", fontSize: "1.05rem" }}>Kayıt ve onay</h2>
      <label className="adm-check"><input type="checkbox" checked={g.signupsOpen} onChange={(e) => setG({ ...g, signupsOpen: e.target.checked })} />Yeni işletme kayıtları açık</label>
      <label className="adm-check"><input type="checkbox" checked={g.requireApproval} onChange={(e) => setG({ ...g, requireApproval: e.target.checked })} />Yeni işletmeler yönetici onayından sonra listelensin</label>
      <h2 style={{ margin: "8px 0 0", fontSize: "1.05rem" }}>Site duyuru bandı</h2>
      <label className="adm-field">Sitenin üstünde görünen kısa not (boş: gösterilmez)<input maxLength={300} value={g.maintenanceNote} onChange={(e) => setG({ ...g, maintenanceNote: e.target.value })} placeholder="Örn. 14 Haziran 02:00–03:00 arası bakım çalışması yapılacaktır." /></label>
      <Msg msg={msg} />
      <div><button className="adm-btn adm-btn--lg adm-btn--primary" disabled={busy === "g"}>{busy === "g" ? "Kaydediliyor…" : "Kaydet"}</button></div>
    </form>
  );
}
