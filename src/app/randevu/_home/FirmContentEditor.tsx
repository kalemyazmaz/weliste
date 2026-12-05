"use client";

import { useState } from "react";

// Profil şablonu düzenlenirken açık firmanın kendi içeriği (yalnız yönetici): açıklama, telefon, adres, Instagram, kapak, logo.
// Şablondan bağımsızdır; "Kaydet" yalnız bu firmayı değiştirir ve işlem kaydına yazılır.

const MAX_CHARS = 600000; // sunucudaki veri URL sınırı

// Görseli tarayıcıda küçültür; sınırı aşarsa kaliteyi ve boyutu düşürerek yeniden dener.
async function shrink(file: File, side: number): Promise<string> {
  const bmp = await createImageBitmap(file);
  try {
    for (let s = side; s >= 320; s = Math.round(s * 0.8)) {
      const k = Math.min(1, s / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
      for (const q of [0.82, 0.7, 0.58]) {
        const url = c.toDataURL("image/jpeg", q);
        if (url.length <= MAX_CHARS) return url;
      }
    }
  } finally { bmp.close(); }
  throw new Error("too_big");
}

type Img = { cur: string | null; next?: string | null };

export function FirmContentEditor({ tenantId, name, initial }: {
  tenantId: string; name: string;
  initial: { description: string; phone: string; address: string; instagram: string; cover: string | null; logo: string | null };
}) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ description: initial.description, phone: initial.phone, address: initial.address, instagram: initial.instagram });
  const [cover, setCover] = useState<Img>({ cur: initial.cover });
  const [logo, setLogo] = useState<Img>({ cur: initial.logo });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const pickImg = async (file: File | undefined, side: number, set: (v: Img) => void, cur: string | null) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { setErr("Yalnızca JPEG, PNG veya WebP görsel yükleyin."); return; }
    try { setErr(""); set({ cur, next: await shrink(file, side) }); } catch { setErr("Görsel küçültülemedi; daha küçük bir dosya deneyin."); }
  };

  const save = async () => {
    const body: Record<string, unknown> = { kind: "content" };
    if (f.description !== initial.description) body.description = f.description;
    if (f.phone !== initial.phone) body.phone = f.phone;
    if (f.address !== initial.address) body.address = f.address;
    if (f.instagram !== initial.instagram) body.instagram = f.instagram;
    if (cover.next !== undefined) body.cover = cover.next;
    if (logo.next !== undefined) body.logo = logo.next;
    if (Object.keys(body).length === 1) { setOpen(false); return; }
    setBusy(true); setErr("");
    try {
      const res = await fetch(`/api/admin/tenants/${encodeURIComponent(tenantId)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) {
        const j = await res.json().catch(() => ({})) as { fields?: string[] };
        throw new Error(j.fields?.length ? `Geçersiz alan: ${j.fields.join(", ")}` : `Kaydedilemedi (${res.status}).`);
      }
      location.reload();
    } catch (e) { setErr(e instanceof Error ? e.message : "Kaydedilemedi."); setBusy(false); }
  };

  const imgRow = (label: string, v: Img, set: (v: Img) => void, side: number) => {
    const shown = v.next !== undefined ? v.next : v.cur;
    return (
      <div className="fce-img">
        <span className="fce-img__prev">{shown ? <img src={shown} alt="" /> : <em>Yok</em>}</span>
        <div className="fce-img__acts">
          <strong>{label}{v.next !== undefined && <small> · değişti</small>}</strong>
          <label className="fce-btn">Görsel seç<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => void pickImg(e.target.files?.[0], side, set, v.cur)} /></label>
          {shown && <button type="button" className="fce-btn" onClick={() => set({ cur: v.cur, next: null })}>Kaldır</button>}
          {v.next !== undefined && <button type="button" className="fce-btn" onClick={() => set({ cur: v.cur })}>Geri al</button>}
        </div>
      </div>
    );
  };

  return (
    <>
      <button type="button" className="fce-open" onClick={() => setOpen(true)}>✎ Bu firmanın içeriğini düzenle</button>
      {open && (
        <div className="hm-edmodal" role="dialog" aria-modal="true" aria-label={`${name} içeriği`} onClick={(e) => { if (e.target === e.currentTarget && !busy) setOpen(false); }}>
          <div className="hm-edmodal__box fce-box">
            <h2>{name}</h2>
            <p>Yalnızca bu firmanın sayfasını değiştirir (şablondan bağımsız). Kayıt yönetici işlem kaydına yazılır.</p>
            {imgRow("Kapak", cover, setCover, 1600)}
            {imgRow("Logo", logo, setLogo, 512)}
            <label className="fce-field">İşletme hakkında<textarea rows={6} maxLength={2000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
            <div className="fce-row">
              <label className="fce-field">Telefon<input maxLength={30} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
              <label className="fce-field">Adres<input maxLength={300} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
            </div>
            <label className="fce-field">Instagram hesabı<input maxLength={120} placeholder="@kullaniciadi veya profil adresi" value={f.instagram} onChange={(e) => setF({ ...f, instagram: e.target.value })} /></label>
            {err && <p role="alert" className="hm-editor__msg is-err">{err}</p>}
            <div className="hm-edmodal__acts">
              <button type="button" onClick={() => setOpen(false)} disabled={busy}>Vazgeç</button>
              <button type="button" className="is-primary" onClick={() => void save()} disabled={busy}>{busy ? "Kaydediliyor…" : "Firmayı kaydet"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
