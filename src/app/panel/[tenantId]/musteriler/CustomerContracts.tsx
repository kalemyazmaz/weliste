"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

// Müşteri sözleşmeleri: şablondan oluşturma, düzenleme, durum, yazdırma ve silme.

interface Contract { id: string; title: string; body: string; status: "taslak" | "imzalandi" | "iptal" | "imza_bekliyor" | "kismen_imzalandi" | "tamamlandi"; createdAt: string; updatedAt: string; kind?: "basit" | "salon"; contractNo?: string | null }
interface Template { id: string; title: string }
const STATUS: Record<Contract["status"], string> = { taslak: "Taslak", imzalandi: "İmzalandı", iptal: "İptal", imza_bekliyor: "İmza bekliyor", kismen_imzalandi: "Kısmen imzalandı", tamamlandi: "Tamamlandı" };
const DAY = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Istanbul" });

export function CustomerContracts({ tenantId, phone, isOwner }: { tenantId: string; phone: string; isOwner: boolean }) {
  const [items, setItems] = useState<Contract[] | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [editing, setEditing] = useState<Contract | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const api = `/api/tenants/${tenantId}`;

  const load = useCallback(async () => {
    const [c, t] = await Promise.all([fetch(`${api}/customers/${phone}/contracts`), fetch(`${api}/contract-templates`)]);
    if (c.ok) setItems(((await c.json()) as { items: Contract[] }).items); else setError("Sözleşmeler alınamadı.");
    if (t.ok) {
      const list = ((await t.json()) as { items: Template[] }).items;
      setTemplates(list);
      setTemplateId((cur) => cur || list[0]?.id || "");
    }
  }, [api, phone]);
  useEffect(() => { load(); }, [load]);

  async function create() {
    setBusy(true); setError(null);
    const r = await fetch(`${api}/customers/${phone}/contracts`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ templateId }) });
    setBusy(false);
    if (!r.ok) { setError("Sözleşme oluşturulamadı."); return; }
    const { id } = (await r.json()) as { id: string };
    const c = await fetch(`${api}/customers/${phone}/contracts`);
    const list = ((await c.json()) as { items: Contract[] }).items;
    setItems(list);
    setEditing(list.find((x) => x.id === id) ?? null);
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true); setError(null);
    const r = await fetch(`${api}/contracts/${editing.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: editing.title, body: editing.body, status: editing.status }) });
    setBusy(false);
    if (!r.ok) { setError("Kaydedilemedi. Başlık en az 2 karakter, metin boş olmamalı."); return; }
    setEditing(null);
    load();
  }

  async function remove(c: Contract) {
    if (!window.confirm(`"${c.title}" silinsin mi? Bu işlem geri alınamaz.`)) return;
    setBusy(true);
    const r = await fetch(`${api}/contracts/${c.id}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" });
    setBusy(false);
    if (r.ok) { setEditing(null); load(); } else setError("Silinemedi.");
  }

  if (editing) {
    return (
      <form className="ca-form ct-editor" onSubmit={save}>
        <div className="ct-editor__head">
          <h3>Sözleşmeyi düzenle</h3>
          <a className="btn btn--ghost btn--sm" href={`/panel/${tenantId}/sozlesme/${editing.id}`} target="_blank" rel="noopener noreferrer">Yazdır</a>
        </div>
        <div className="ca-grid">
          <label className="ap-field">Başlık<input className="ap-input" value={editing.title} maxLength={120} onChange={(e) => setEditing({ ...editing, title: e.target.value })} /></label>
          <label className="ap-field">Durum
            <select className="ap-input" value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as Contract["status"] })}>
              {(["taslak", "imzalandi", "iptal"] as const).map((k) => <option key={k} value={k}>{STATUS[k]}</option>)}
            </select>
          </label>
        </div>
        <label className="ap-field">Metin<textarea className="ap-input ct-text" value={editing.body} maxLength={20000} onChange={(e) => setEditing({ ...editing, body: e.target.value })} /></label>
        <p className="ca-muted">Kaydetmeden yazdırırsanız son kaydedilen metin yazdırılır.</p>
        {error && <p role="alert" className="ap-error">{error}</p>}
        <div className="ap-actions">
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>{busy ? "Kaydediliyor…" : "Kaydet"}</button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditing(null)}>Vazgeç</button>
          <button type="button" className="btn btn--ghost btn--sm ap-danger" disabled={busy} onClick={() => remove(editing)}>Sil</button>
        </div>
      </form>
    );
  }

  return (
    <div className="ca">
      <div className="ca-form">
        <h3>Yeni sözleşme</h3>
        {templates.length ? (
          <div className="ca-item">
            <select className="ap-input" value={templateId} onChange={(e) => setTemplateId(e.target.value)} aria-label="Şablon">
              {templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
            <button type="button" className="btn btn--primary btn--sm" disabled={busy || !templateId} onClick={create}>Oluştur</button>
          </div>
        ) : <p className="ca-muted">Şablon yükleniyor…</p>}
        <p className="ca-muted">Müşteri adı, telefon, hizmet, tarih ve tutarlar şablona otomatik yazılır; sonra metni düzenleyebilirsiniz.{isOwner && <> <Link href={`/panel/${tenantId}/sozlesme-sablonlari`}>Şablonları düzenle</Link></>}</p>
      </div>
      {error && <p role="alert" className="ap-error">{error}</p>}
      {items === null ? <p className="ca-muted">Yükleniyor…</p> : items.length === 0 ? <p className="ca-muted">Bu müşteriye ait sözleşme yok.</p> : (
        <ul className="ca-list">
          {items.map((c) => (
            <li key={c.id} className="ca-row">
              <span className="ca-row__main"><strong>{c.title}</strong><span>{c.contractNo ? `No ${c.contractNo} · ` : ""}{DAY.format(new Date(c.createdAt))} · {STATUS[c.status] ?? c.status}</span></span>
              <span className="ct-actions">
                {c.kind === "salon" ? (
                  // Salon sözleşmeleri sözleşme modülünde yönetilir (imzalı içerik değiştirilemez).
                  <a className="btn btn--ghost btn--sm" href={`/panel/${tenantId}/sozlesmeler/${c.id}`}>Aç</a>
                ) : <>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditing(c)}>Düzenle</button>
                  <a className="btn btn--ghost btn--sm" href={`/panel/${tenantId}/sozlesme/${c.id}`} target="_blank" rel="noopener noreferrer">Yazdır</a>
                </>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
