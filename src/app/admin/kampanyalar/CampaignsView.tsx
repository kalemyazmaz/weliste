"use client";

import { useState } from "react";
import type { Campaign } from "@/lib/admin-billing";
import { Msg, useAdmin } from "../admin-client";
import { DAY, TL, today } from "../fmt";

type Form = { title: string; description: string; code: string; discountType: "percent" | "amount"; discountValue: string; packages: string[]; startsOn: string; endsOn: string; usageLimit: string; active: boolean; showPublic: boolean };
const empty: Form = { title: "", description: "", code: "", discountType: "percent", discountValue: "10", packages: [], startsOn: "", endsOn: "", usageLimit: "", active: true, showPublic: false };

function state(c: Campaign, now: string): [string, string] {
  if (!c.active) return ["Pasif", "bad"];
  if (c.startsOn && now < c.startsOn) return ["Başlamadı", "info"];
  if (c.endsOn && now > c.endsOn) return ["Süresi doldu", "bad"];
  if (c.usageLimit !== null && c.used >= c.usageLimit) return ["Limit doldu", "warn"];
  return ["Geçerli", "ok"];
}

export function CampaignsView({ campaigns, packages }: { campaigns: Campaign[]; packages: Array<{ id: string; name: string }> }) {
  const { busy, msg, run } = useAdmin();
  const [edit, setEdit] = useState<{ id: string | null; f: Form } | null>(null);
  const now = today();
  const open = (c?: Campaign) => setEdit(c ? { id: c.id, f: { title: c.title, description: c.description, code: c.code, discountType: c.discountType, discountValue: String(c.discountValue), packages: c.packages, startsOn: c.startsOn ?? "", endsOn: c.endsOn ?? "", usageLimit: c.usageLimit === null ? "" : String(c.usageLimit), active: c.active, showPublic: c.showPublic } } : { id: null, f: empty });
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!edit) return;
    const body = { ...edit.f, discountValue: Number(edit.f.discountValue), usageLimit: edit.f.usageLimit ? Number(edit.f.usageLimit) : null };
    const ok = edit.id ? await run("save", `/api/admin/campaigns/${edit.id}`, "PATCH", body, "Kampanya güncellendi.") : await run("save", "/api/admin/campaigns", "POST", body, "Kampanya oluşturuldu.");
    if (ok) setEdit(null);
  }
  const f = edit?.f;
  const set = (p: Partial<Form>) => edit && setEdit({ ...edit, f: { ...edit.f, ...p } });
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div><button type="button" className="adm-btn adm-btn--lg adm-btn--primary" onClick={() => (edit ? setEdit(null) : open())}>{edit ? "Formu kapat" : "+ Yeni kampanya"}</button></div>
      <Msg msg={msg} />
      {edit && f && (
        <form className="adm-card adm-form" onSubmit={save}>
          <h2 style={{ margin: 0, fontSize: "1.05rem" }}>{edit.id ? "Kampanyayı düzenle" : "Yeni kampanya"}</h2>
          <div className="row">
            <label className="adm-field">Başlık<input required minLength={2} maxLength={120} value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="Örn. Yaz başlangıcı" /></label>
            <label className="adm-field">Kod<input required value={f.code} maxLength={30} pattern="[A-Za-z0-9_-]{3,30}" onChange={(e) => set({ code: e.target.value.toUpperCase() })} placeholder="YAZ2027" /></label>
            <label className="adm-field">İndirim türü<select value={f.discountType} onChange={(e) => set({ discountType: e.target.value as Form["discountType"] })}><option value="percent">Yüzde (%)</option><option value="amount">Tutar (TL)</option></select></label>
            <label className="adm-field">İndirim<input type="number" min={0.01} step="0.01" max={f.discountType === "percent" ? 100 : undefined} required value={f.discountValue} onChange={(e) => set({ discountValue: e.target.value })} /></label>
          </div>
          <label className="adm-field">Açıklama (sitede gösterilirse görünür)<textarea maxLength={500} value={f.description} onChange={(e) => set({ description: e.target.value })} /></label>
          <div className="row">
            <label className="adm-field">Başlangıç<input type="date" value={f.startsOn} onChange={(e) => set({ startsOn: e.target.value })} /></label>
            <label className="adm-field">Bitiş<input type="date" value={f.endsOn} onChange={(e) => set({ endsOn: e.target.value })} /></label>
            <label className="adm-field">Kullanım sınırı (boş: sınırsız)<input type="number" min={1} value={f.usageLimit} onChange={(e) => set({ usageLimit: e.target.value })} /></label>
          </div>
          <fieldset style={{ border: 0, margin: 0, padding: 0 }}><legend className="adm-field" style={{ marginBottom: 6 }}>Geçerli paketler (hiçbiri seçilmezse tümü)</legend>
            <div className="adm-filter">{packages.map((p) => <label key={p.id} className="adm-check" style={{ flex: "0 0 auto" }}><input type="checkbox" checked={f.packages.includes(p.id)} onChange={(e) => set({ packages: e.target.checked ? [...f.packages, p.id] : f.packages.filter((x) => x !== p.id) })} />{p.name}</label>)}</div>
          </fieldset>
          <div className="adm-filter">
            <label className="adm-check" style={{ flex: "0 0 auto" }}><input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} />Aktif</label>
            <label className="adm-check" style={{ flex: "0 0 auto" }}><input type="checkbox" checked={f.showPublic} onChange={(e) => set({ showPublic: e.target.checked })} />İşletmeler için sayfasında göster</label>
          </div>
          <div><button className="adm-btn adm-btn--lg adm-btn--primary" disabled={busy === "save"}>{busy === "save" ? "Kaydediliyor…" : "Kaydet"}</button></div>
        </form>
      )}
      <div className="adm-tablewrap">
        <table className="adm-table">
          <thead><tr><th>Kampanya</th><th>Kod</th><th className="num">İndirim</th><th>Tarih</th><th className="num">Kullanım</th><th>Durum</th><th /></tr></thead>
          <tbody>
            {campaigns.length === 0 && <tr><td colSpan={7} className="adm-empty">Henüz kampanya yok.</td></tr>}
            {campaigns.map((c) => {
              const [label, tone] = state(c, now);
              return (
                <tr key={c.id}>
                  <td><strong>{c.title}</strong><small>{c.packages.length ? c.packages.map((p) => packages.find((x) => x.id === p)?.name ?? p).join(", ") : "Tüm paketler"}{c.showPublic ? " · sitede" : ""}</small></td>
                  <td><code>{c.code}</code></td>
                  <td className="num">{c.discountType === "percent" ? `%${c.discountValue}` : TL(c.discountValue)}</td>
                  <td>{c.startsOn || c.endsOn ? `${DAY(c.startsOn)} – ${DAY(c.endsOn)}` : "Süresiz"}</td>
                  <td className="num">{c.used}{c.usageLimit !== null ? ` / ${c.usageLimit}` : ""}</td>
                  <td><span className={`adm-pill adm-pill--${tone}`}>{label}</span></td>
                  <td><div className="acts">
                    <button type="button" className="adm-btn" onClick={() => open(c)}>Düzenle</button>
                    <button type="button" className="adm-btn adm-btn--danger" disabled={busy === c.id} onClick={() => { if (confirm(`${c.code} silinsin mi?${c.used ? " Kullanıldığı ödemelerde kod adı kalır." : ""}`)) void run(c.id, `/api/admin/campaigns/${c.id}`, "DELETE", undefined, "Kampanya silindi."); }}>Sil</button>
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
