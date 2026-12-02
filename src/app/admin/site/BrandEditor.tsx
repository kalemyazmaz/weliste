"use client";

import { useState } from "react";
import type { BrandSettings } from "@/lib/site-defaults";
import { Msg, useAdmin } from "../admin-client";

// Logo dosyası tarayıcıda küçültülür (en fazla 600×200 px) ve PNG/WebP veri URL'si olarak kaydedilir.
async function shrink(file: File): Promise<string> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("type");
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 600 / bmp.width, 200 / bmp.height);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  let url = c.toDataURL("image/png");
  if (url.length > 380_000) url = c.toDataURL("image/webp", 0.9);
  if (url.length > 380_000) throw new Error("size");
  return url;
}

export function BrandEditor({ brand }: { brand: BrandSettings }) {
  const { busy, msg, setMsg, run } = useAdmin();
  const [b, setB] = useState(brand);
  async function pick(kind: "desktopLogo" | "mobileLogo", f: File | undefined) {
    if (!f) return;
    try { setB({ ...b, [kind]: await shrink(f) }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message === "type" ? "Yalnız PNG, JPEG veya WebP yükleyin (SVG desteklenmez)." : "Logo çok büyük; daha küçük bir dosya deneyin." }); }
  }
  const slot = (kind: "desktopLogo" | "mobileLogo", title: string, hint: string) => (
    <div className="adm-form">
      <strong>{title}</strong>
      <div className="adm-logo-prev">{b[kind] ? <img src={b[kind]} alt={title} style={{ height: b.logoHeight }} /> : <span className="adm-muted">Logo yok — varsayılan sembol ve site adı kullanılır</span>}</div>
      <p className="adm-muted" style={{ margin: 0 }}>{hint}</p>
      <div className="adm-filter">
        <label className="adm-btn" style={{ flex: "0 0 auto" }}>Dosya seç<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => void pick(kind, e.target.files?.[0])} /></label>
        {b[kind] && <button type="button" className="adm-btn adm-btn--danger" style={{ flex: "0 0 auto" }} onClick={() => setB({ ...b, [kind]: "" })}>Kaldır</button>}
      </div>
    </div>
  );
  return (
    <form className="adm-card adm-form" onSubmit={(e) => { e.preventDefault(); void run("brand", "/api/admin/settings/brand", "PUT", b, "Logo ve marka ayarları kaydedildi."); }}>
      <header><h2>Logo ve marka</h2></header>
      <div className="adm-grid2">
        {slot("desktopLogo", "Masaüstü logosu", "Geniş ekranlarda üst menüde görünür. Yatay, şeffaf zeminli PNG önerilir.")}
        {slot("mobileLogo", "Mobil logo", "640 px ve altındaki ekranlarda kullanılır. Boşsa masaüstü logosu gösterilir. Kare sembol önerilir.")}
      </div>
      <div className="row">
        <label className="adm-field">Site adı<input value={b.siteName} minLength={2} maxLength={40} onChange={(e) => setB({ ...b, siteName: e.target.value })} /></label>
        <label className="adm-field">Logo yüksekliği ({b.logoHeight} px)<input type="range" min={20} max={64} value={b.logoHeight} onChange={(e) => setB({ ...b, logoHeight: Number(e.target.value) })} /></label>
        <label className="adm-check" style={{ alignSelf: "end" }}><input type="checkbox" checked={b.showName} onChange={(e) => setB({ ...b, showName: e.target.checked })} />Logonun yanında site adını göster</label>
      </div>
      <Msg msg={msg} />
      <div><button className="adm-btn adm-btn--lg adm-btn--primary" disabled={busy === "brand"}>{busy === "brand" ? "Kaydediliyor…" : "Kaydet"}</button></div>
    </form>
  );
}
