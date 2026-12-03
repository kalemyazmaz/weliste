"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PhotoField } from "../PhotoField";
import { phoneLabel } from "../format";
import { maskPhone } from "@/lib/phone-mask";

// Müşteriyi düzenle (Stitch mobil düzenleme pencereleri düzeninde): kişi bilgileri, düğün/etkinlik, diğer bilgiler.
// Detay sayfasından açılır; masaüstünde sağ çekmece, mobilde tam ekran.

interface EditData { phone: string; name: string; email: string; birthDate: string | null; gender: string; photo: string | null; eventDate: string | null; venue: string; tags: string[]; tcMasked?: string; address?: string }

export function CustomerEditSheet({ tenantId, data, isOwner, maskPhones, onClose }: { tenantId: string; data: EditData; isOwner: boolean; maskPhones: boolean; onClose: () => void }) {
  const router = useRouter();
  const [photo, setPhoto] = useState<string | null>(data.photo);
  const [tags, setTags] = useState<string[]>(data.tags);
  const [tagInput, setTagInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [onClose]);

  const addTag = (raw: string) => {
    const parts = raw.split(",").map((t) => t.trim().replace(/^#/, "")).filter(Boolean);
    if (!parts.length) return;
    setTags((cur) => [...new Set([...cur, ...parts])].slice(0, 12));
    setTagInput("");
  };

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const allTags = tagInput.trim() ? [...new Set([...tags, ...tagInput.split(",").map((t) => t.trim().replace(/^#/, "")).filter(Boolean)])] : tags;
    setBusy(true); setError(null);
    const res = await fetch(`/api/tenants/${tenantId}/customers/${data.phone}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: f.get("name"), email: f.get("email"), birthDate: f.get("birthDate"), gender: f.get("gender"), photo,
        eventDate: f.get("eventDate") || null, venue: f.get("venue") ?? "", tags: allTags,
        tcNo: String(f.get("tcNo") ?? ""), address: f.get("address") ?? "",
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { fields?: string[] };
      const names: Record<string, string> = { email: "e-posta", birthDate: "doğum tarihi", eventDate: "etkinlik tarihi", venue: "mekân", tcNo: "T.C. kimlik no", tags: "etiketler (en fazla 12, her biri 24 karakter)", photo: "fotoğraf" };
      setError(body.fields?.length ? `Kontrol edin: ${body.fields.map((x) => names[x] ?? x).join(", ")}.` : "Kaydedilemedi.");
      return;
    }
    onClose();
    router.refresh();
  }

  async function removeProfile() {
    if (!window.confirm("Profil bilgileri ve not silinsin mi? Randevu geçmişi korunur.")) return;
    setBusy(true);
    const res = await fetch(`/api/tenants/${tenantId}/customers/${data.phone}`, { method: "DELETE" });
    setBusy(false);
    if (res.ok) { router.push(`/panel/${tenantId}/musteriler`); router.refresh(); } else setError("Silinemedi.");
  }

  return (
    <div className="dr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dr ce" role="dialog" aria-modal="true" aria-label="Müşteriyi düzenle">
        <header className="dr-head">
          <div><p className="dr-eyebrow"><span>Müşteri profili</span></p><h2>Müşteriyi düzenle</h2><p className="dr-desc">{data.name || "İsimsiz müşteri"} · {maskPhones ? maskPhone(data.phone) : phoneLabel(data.phone)}</p></div>
          <button type="button" className="ap-icon-btn" onClick={onClose} aria-label="Kapat"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        </header>
        <div className="dr-body">
          <form id="ce-form" className="dr-form" onSubmit={save}>
            <section className="dr-sec">
              <h3 className="dr-sec__title">1. Kişi bilgileri</h3>
              <PhotoField value={photo} onChange={setPhoto} />
              <label className="ap-field">Ad soyad<input className="ap-input" name="name" defaultValue={data.name} maxLength={120} placeholder="Zeynep & Caner Aydın" /></label>
              <label className="ap-field">Telefon<input className="ap-input" value={maskPhones ? maskPhone(data.phone) : phoneLabel(data.phone)} readOnly aria-readonly="true" /><small className="ce-hint">Telefon müşterinin kimliğidir; değiştirmek için müşteri listesinden birleştirin.</small></label>
              <label className="ap-field"><span>E-posta <small className="ce-opt">İsteğe bağlı</small></span><input className="ap-input" name="email" type="email" defaultValue={data.email} placeholder="ornek@mail.com" /></label>
            </section>
            <section className="dr-sec">
              <h3 className="dr-sec__title">Sözleşme bilgileri <small className="ce-opt">İsteğe bağlı</small></h3>
              <div className="dr-grid">
                <label className="ap-field">T.C. kimlik no<input className="ap-input" name="tcNo" inputMode="numeric" autoComplete="off" maxLength={11} placeholder={data.tcMasked ? `${data.tcMasked} (kayıtlı)` : "11 hane"} /></label>
                <label className="ap-field">Adres<input className="ap-input" name="address" defaultValue={data.address ?? ""} maxLength={300} placeholder="Açık adres" /></label>
              </div>
              <p className="ca-muted">T.C. kimlik numarası panelde maskeli gösterilir; yalnızca sözleşme belgesine tam yazılır. Boş bırakırsanız kayıtlı numara korunur.</p>
            </section>
            <section className="dr-sec">
              <h3 className="dr-sec__title">2. Düğün / etkinlik</h3>
              <div className="dr-grid">
                <label className="ap-field">Tarih<input className="ap-input" name="eventDate" type="date" defaultValue={data.eventDate ?? ""} /></label>
                <label className="ap-field">Mekân<input className="ap-input" name="venue" defaultValue={data.venue} maxLength={160} placeholder="Korupark Botanik Bahçesi" /></label>
              </div>
              <div className="ap-field">
                <span>Etiketler <small className="ce-opt">{tags.length}/12</small></span>
                {tags.length > 0 && (
                  <div className="ce-tags">
                    {tags.map((t) => <button key={t} type="button" className="ce-tag" onClick={() => setTags((x) => x.filter((y) => y !== t))} aria-label={`${t} etiketini kaldır`}>#{t} <span aria-hidden="true">✕</span></button>)}
                  </div>
                )}
                <input className="ap-input" value={tagInput} onChange={(e) => setTagInput(e.target.value)} placeholder="VIP, Doğal ışık… (Enter ile ekleyin)" aria-label="Etiket ekle"
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(tagInput); } }} onBlur={() => addTag(tagInput)} disabled={tags.length >= 12} />
              </div>
            </section>
            <section className="dr-sec">
              <h3 className="dr-sec__title">3. Diğer bilgiler</h3>
              <div className="dr-grid">
                <label className="ap-field">Doğum tarihi<input className="ap-input" name="birthDate" type="date" defaultValue={data.birthDate ?? ""} /></label>
                <label className="ap-field">Cinsiyet
                  <select className="ap-input" name="gender" defaultValue={data.gender}>
                    <option value="">Belirtilmemiş</option>
                    <option value="kadin">Kadın</option>
                    <option value="erkek">Erkek</option>
                    <option value="belirtilmemis">Belirtmek istemiyorum</option>
                  </select>
                </label>
              </div>
            </section>
            {error && <p role="alert" className="ap-error">{error}</p>}
          </form>
          {isOwner && (
            <div className="dr-extra">
              <span><strong>Profili kaldır</strong><small>Profil bilgileri ve not silinir; randevu ve ödeme geçmişi korunur.</small></span>
              <button type="button" className="btn btn--ghost btn--sm dr-extra__del" disabled={busy} onClick={removeProfile}>Profili sil</button>
            </div>
          )}
          <footer className="dr-foot">
            <span className="dr-foot__sum" />
            <button type="button" className="btn btn--ghost" onClick={onClose}>Vazgeç</button>
            <button type="submit" form="ce-form" className="btn btn--primary" disabled={busy}>{busy ? "Kaydediliyor…" : "Değişiklikleri kaydet"}</button>
          </footer>
        </div>
      </div>
    </div>
  );
}
