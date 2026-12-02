"use client";

import { useState } from "react";
import type { CmsPage } from "@/lib/admin-content";
import { CmsBody } from "@/components/cms-body";
import { Msg, useAdmin } from "../admin-client";
import { DT } from "../fmt";

type Form = { slug: string; title: string; description: string; body: string; published: boolean };
const slugify = (s: string) => {
  const tr: Record<string, string> = { ğ: "g", ü: "u", ş: "s", ı: "i", ö: "o", ç: "c" };
  return s.toLocaleLowerCase("tr-TR").replace(/[ğüşıöç]/g, (c) => tr[c]).normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
};

export function PagesView({ pages }: { pages: CmsPage[] }) {
  const { busy, msg, run } = useAdmin();
  const [edit, setEdit] = useState<{ id: string | null; f: Form; slugTouched: boolean } | null>(null);
  const [preview, setPreview] = useState(false);
  const open = (p?: CmsPage) => { setPreview(false); setEdit(p ? { id: p.id, f: { slug: p.slug, title: p.title, description: p.description, body: p.body, published: p.published }, slugTouched: true } : { id: null, f: { slug: "", title: "", description: "", body: "", published: false }, slugTouched: false }); };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!edit) return;
    const ok = edit.id ? await run("save", `/api/admin/pages/${edit.id}`, "PATCH", edit.f, "Sayfa kaydedildi.") : await run("save", "/api/admin/pages", "POST", edit.f, "Sayfa oluşturuldu.");
    if (ok) setEdit(null);
  }
  const f = edit?.f;
  const set = (p: Partial<Form>) => edit && setEdit({ ...edit, f: { ...edit.f, ...p } });
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div><button type="button" className="adm-btn adm-btn--lg adm-btn--primary" onClick={() => (edit ? setEdit(null) : open())}>{edit ? "Düzenleyiciyi kapat" : "+ Sayfa ekle"}</button></div>
      <Msg msg={msg} />
      {edit && f && (
        <form className="adm-card adm-form" onSubmit={save}>
          <div className="row">
            <label className="adm-field">Başlık<input required minLength={2} maxLength={120} value={f.title} onChange={(e) => set({ title: e.target.value, ...(edit.slugTouched ? {} : { slug: slugify(e.target.value) }) })} /></label>
            <label className="adm-field">Adres (/sayfa/…)<input required value={f.slug} maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*" onChange={(e) => setEdit({ ...edit, slugTouched: true, f: { ...f, slug: slugify(e.target.value) } })} /></label>
          </div>
          <label className="adm-field">Kısa açıklama (arama motorları ve paylaşım için)<input maxLength={300} value={f.description} onChange={(e) => set({ description: e.target.value })} /></label>
          <div className="adm-tabs"><button type="button" className={!preview ? "is-on" : ""} onClick={() => setPreview(false)}>Yaz</button><button type="button" className={preview ? "is-on" : ""} onClick={() => setPreview(true)}>Önizle</button></div>
          {preview ? <div className="adm-card" style={{ background: "var(--bg)" }}><div className="cms" style={{ padding: 8 }}><h1>{f.title}</h1>{f.description && <p className="cms-lead">{f.description}</p>}<CmsBody text={f.body} /></div></div> : (
            <label className="adm-field">İçerik<textarea className="is-code" maxLength={50000} value={f.body} onChange={(e) => set({ body: e.target.value })} placeholder={"## Ara başlık\n\nParagraf metni. **Kalın** yazı ve [bağlantı](/randevu).\n\n- Liste maddesi\n- İkinci madde"} /></label>
          )}
          <p className="adm-muted" style={{ margin: 0 }}>Biçim: <code>## Başlık</code>, <code>### Alt başlık</code>, <code>- madde</code>, <code>1. madde</code>, <code>&gt; alıntı</code>, <code>**kalın**</code>, <code>*eğik*</code>, <code>[metin](/adres)</code>. Paragraflar arasında boş satır bırakın.</p>
          <label className="adm-check"><input type="checkbox" checked={f.published} onChange={(e) => set({ published: e.target.checked })} />Yayında</label>
          <div className="acts" style={{ justifyContent: "flex-start" }}>
            <button className="adm-btn adm-btn--lg adm-btn--primary" disabled={busy === "save"}>{busy === "save" ? "Kaydediliyor…" : "Kaydet"}</button>
            {edit.id && f.published && <a className="adm-btn adm-btn--lg" href={`/sayfa/${f.slug}`} target="_blank" rel="noreferrer">Sayfayı aç ↗</a>}
          </div>
        </form>
      )}
      <div className="adm-tablewrap">
        <table className="adm-table">
          <thead><tr><th>Sayfa</th><th>Adres</th><th>Son değişiklik</th><th>Durum</th><th /></tr></thead>
          <tbody>
            {pages.length === 0 && <tr><td colSpan={5} className="adm-empty">Henüz sayfa yok.</td></tr>}
            {pages.map((p) => (
              <tr key={p.id}>
                <td><strong>{p.title}</strong>{p.description && <small>{p.description}</small>}</td>
                <td><code>/sayfa/{p.slug}</code></td>
                <td>{DT(p.updatedAt)}</td>
                <td><span className={`adm-pill ${p.published ? "adm-pill--ok" : "adm-pill--warn"}`}>{p.published ? "Yayında" : "Taslak"}</span></td>
                <td><div className="acts">
                  {p.published && <a className="adm-btn" href={`/sayfa/${p.slug}`} target="_blank" rel="noreferrer">Aç ↗</a>}
                  <button type="button" className="adm-btn" onClick={() => open(p)}>Düzenle</button>
                  <button type="button" className="adm-btn adm-btn--danger" disabled={busy === p.id} onClick={() => { if (confirm(`"${p.title}" sayfası silinsin mi? Bu adrese verilen bağlantılar çalışmaz.`)) void run(p.id, `/api/admin/pages/${p.id}`, "DELETE", undefined, "Sayfa silindi."); }}>Sil</button>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
