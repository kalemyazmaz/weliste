"use client";

import { useState } from "react";
import type { Announcement, AnnounceLevel } from "@/lib/admin-content";
import { SECTOR_KEYS, SECTORS } from "@/lib/sectors";
import { Msg, useAdmin } from "../admin-client";
import { DT } from "../fmt";

type Form = { title: string; body: string; level: AnnounceLevel; audience: string; startsAt: string; endsAt: string; active: boolean };
const LEVEL: Record<AnnounceLevel, string> = { info: "Bilgi", warning: "Uyarı", success: "Müjde" };
const local = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
const aud = (a: string) => (a === "all" ? "Tüm işletmeler" : SECTORS[a as keyof typeof SECTORS]?.label ?? a);

export function AnnouncementsView({ items }: { items: Announcement[] }) {
  const { busy, msg, run } = useAdmin();
  const [edit, setEdit] = useState<{ id: string | null; f: Form } | null>(null);
  const now = Date.now();
  const open = (a?: Announcement) => setEdit(a ? { id: a.id, f: { title: a.title, body: a.body, level: a.level, audience: a.audience, startsAt: local(a.startsAt), endsAt: local(a.endsAt), active: a.active } } : { id: null, f: { title: "", body: "", level: "info", audience: "all", startsAt: "", endsAt: "", active: true } });
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!edit) return;
    const body = { ...edit.f, startsAt: edit.f.startsAt ? new Date(edit.f.startsAt).toISOString() : null, endsAt: edit.f.endsAt ? new Date(edit.f.endsAt).toISOString() : null };
    const ok = edit.id ? await run("save", `/api/admin/announcements/${edit.id}`, "PATCH", body, "Duyuru güncellendi.") : await run("save", "/api/admin/announcements", "POST", body, "Duyuru yayınlandı.");
    if (ok) setEdit(null);
  }
  const f = edit?.f;
  const set = (p: Partial<Form>) => edit && setEdit({ ...edit, f: { ...edit.f, ...p } });
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div><button type="button" className="adm-btn adm-btn--lg adm-btn--primary" onClick={() => (edit ? setEdit(null) : open())}>{edit ? "Formu kapat" : "+ Yeni duyuru"}</button></div>
      <Msg msg={msg} />
      {edit && f && (
        <form className="adm-card adm-form" onSubmit={save}>
          <div className="row">
            <label className="adm-field">Başlık<input required minLength={2} maxLength={120} value={f.title} onChange={(e) => set({ title: e.target.value })} /></label>
            <label className="adm-field">Tür<select value={f.level} onChange={(e) => set({ level: e.target.value as AnnounceLevel })}>{Object.entries(LEVEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="adm-field">Hedef<select value={f.audience} onChange={(e) => set({ audience: e.target.value })}><option value="all">Tüm işletmeler</option>{SECTOR_KEYS.map((k) => <option key={k} value={k}>{SECTORS[k].label}</option>)}</select></label>
          </div>
          <label className="adm-field">Metin<textarea maxLength={1000} value={f.body} onChange={(e) => set({ body: e.target.value })} /></label>
          <div className="row">
            <label className="adm-field">Başlangıç (boş: hemen)<input type="datetime-local" value={f.startsAt} onChange={(e) => set({ startsAt: e.target.value })} /></label>
            <label className="adm-field">Bitiş (boş: süresiz)<input type="datetime-local" value={f.endsAt} onChange={(e) => set({ endsAt: e.target.value })} /></label>
          </div>
          <label className="adm-check"><input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} />Yayında</label>
          <div className={`ann ann--${f.level}`} aria-label="Önizleme"><strong>{f.title || "Başlık"}</strong>{f.body && <p>{f.body}</p>}</div>
          <div><button className="adm-btn adm-btn--lg adm-btn--primary" disabled={busy === "save"}>{busy === "save" ? "Kaydediliyor…" : "Kaydet"}</button></div>
        </form>
      )}
      <div className="adm-tablewrap">
        <table className="adm-table">
          <thead><tr><th>Duyuru</th><th>Hedef</th><th>Zaman</th><th>Durum</th><th /></tr></thead>
          <tbody>
            {items.length === 0 && <tr><td colSpan={5} className="adm-empty">Henüz duyuru yok.</td></tr>}
            {items.map((a) => {
              const live = a.active && new Date(a.startsAt).getTime() <= now && (!a.endsAt || new Date(a.endsAt).getTime() > now);
              return (
                <tr key={a.id}>
                  <td style={{ maxWidth: 420 }}><strong>{a.title}</strong><small>{LEVEL[a.level]}{a.body ? ` · ${a.body.slice(0, 120)}` : ""}</small></td>
                  <td>{aud(a.audience)}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{DT(a.startsAt)}<small>{a.endsAt ? `bitiş ${DT(a.endsAt)}` : "süresiz"}</small></td>
                  <td><span className={`adm-pill adm-pill--${live ? "ok" : a.active ? "info" : "bad"}`}>{live ? "Yayında" : a.active ? "Zamanlandı / bitti" : "Pasif"}</span></td>
                  <td><div className="acts">
                    <button type="button" className="adm-btn" onClick={() => open(a)}>Düzenle</button>
                    <button type="button" className="adm-btn adm-btn--danger" disabled={busy === a.id} onClick={() => { if (confirm("Duyuru silinsin mi?")) void run(a.id, `/api/admin/announcements/${a.id}`, "DELETE", undefined, "Duyuru silindi."); }}>Sil</button>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
