"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// Randevu sayfası sağ sütunu: bekleyen teklif talepleri (düğün salonu / organizasyon) ve stüdyo notları.

export interface Inquiry { id: string; name: string; phone: string; eventDate: string | null; guestCount: number | null; message: string; createdAt: string }
export interface Note { id: string; title: string; body: string; done: boolean; createdAt: string }

const DAY = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", weekday: "short", timeZone: "Europe/Istanbul" });
const AGO = new Intl.RelativeTimeFormat("tr-TR", { numeric: "auto" });
const ago = (iso: string) => {
  const h = Math.round((Date.now() - new Date(iso).getTime()) / 3600000);
  return h < 24 ? AGO.format(-h, "hour") : AGO.format(-Math.round(h / 24), "day");
};

export function InquiriesPanel({ tenantId, items }: { tenantId: string; items: Inquiry[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function setStatus(id: string, status: "teklif_verildi" | "kapandi") {
    setBusy(id); setError(null);
    const r = await fetch(`/api/tenants/${tenantId}/venue/inquiries/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
    setBusy(null);
    if (r.ok) router.refresh(); else setError("Talep güncellenemedi.");
  }
  return (
    <section className="ap-flow">
      <header><h2><i aria-hidden="true" className="is-warn" />Bekleyen talepler</h2>{items.length > 0 && <span className="ap-flow__badge">{items.length} yeni</span>}</header>
      {items.length === 0 ? <p className="ap-flow__empty">Yanıt bekleyen teklif talebi yok.</p> : items.map((q) => (
        <article key={q.id} className="ap-flow__item">
          <span className="ap-req__src">Web formu · {ago(q.createdAt)}{q.eventDate ? ` · ${DAY.format(new Date(`${q.eventDate}T12:00:00+03:00`))}` : ""}</span>
          <strong>{q.name}</strong>
          <span>{[q.guestCount ? `${q.guestCount} kişi` : null, q.message ? q.message.slice(0, 80) : null].filter(Boolean).join(" · ") || "Mesaj yok"}</span>
          <div className="ap-flow__actions">
            <button type="button" className="btn btn--primary btn--sm" disabled={busy === q.id} onClick={() => setStatus(q.id, "teklif_verildi")}>Teklif verildi</button>
            <a className="btn btn--ghost btn--sm" href={`tel:+${q.phone.replace(/\D/g, "")}`}>Ara</a>
            <button type="button" className="ap-icon-btn ap-icon-btn--box" disabled={busy === q.id} onClick={() => setStatus(q.id, "kapandi")} aria-label={`${q.name} talebini kapat`} title="Kapat">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </div>
        </article>
      ))}
      {error && <p role="alert" className="ap-error">{error}</p>}
      <a className="ap-flow__more" href={`/panel/${tenantId}/teklifler`}>Tüm talepler</a>
    </section>
  );
}

export function NotesPanel({ tenantId, initial }: { tenantId: string; initial: Note[] }) {
  const [notes, setNotes] = useState(initial);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const api = `/api/tenants/${tenantId}/notes`;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const r = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, body }) });
    if (!r.ok) { setError("Not eklenemedi."); return; }
    const { note } = (await r.json()) as { note: Note };
    setNotes([note, ...notes]); setTitle(""); setBody(""); setAdding(false);
  }
  async function toggle(n: Note) {
    setNotes(notes.map((x) => (x.id === n.id ? { ...x, done: !x.done } : x)));
    const r = await fetch(`${api}/${n.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ done: !n.done }) });
    if (!r.ok) { setNotes(notes); setError("Not güncellenemedi."); }
  }
  async function remove(n: Note) {
    if (!window.confirm(`"${n.title}" notu silinsin mi?`)) return;
    const r = await fetch(`${api}/${n.id}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" });
    if (r.ok) setNotes(notes.filter((x) => x.id !== n.id)); else setError("Not silinemedi.");
  }
  const sorted = [...notes].sort((a, b) => Number(a.done) - Number(b.done));

  return (
    <section className="ap-flow">
      <header>
        <h2><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2" /></svg>Stüdyo notları</h2>
        {!adding && <button type="button" className="ap-link" onClick={() => setAdding(true)}>+ Not ekle</button>}
      </header>
      {adding && (
        <form className="ap-note-form" onSubmit={add}>
          <input className="ap-input" placeholder="Başlık (örn. Işık setini hazırla)" value={title} maxLength={120} required autoFocus onChange={(e) => setTitle(e.target.value)} />
          <textarea className="ap-input" placeholder="Ayrıntı (isteğe bağlı)" rows={2} value={body} maxLength={500} onChange={(e) => setBody(e.target.value)} />
          <div className="ap-flow__actions">
            <button type="submit" className="btn btn--primary btn--sm">Ekle</button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setAdding(false); setTitle(""); setBody(""); }}>Vazgeç</button>
          </div>
        </form>
      )}
      {sorted.length === 0 && !adding ? <p className="ap-flow__empty">Henüz not yok. Ekip için hatırlatmaları buraya yazın.</p> : (
        <ul className="ap-notes">
          {sorted.map((n) => (
            <li key={n.id} className={n.done ? "is-done" : ""}>
              <label>
                <input type="checkbox" checked={n.done} onChange={() => toggle(n)} />
                <span><strong>{n.title}</strong>{n.body && <small>{n.body}</small>}</span>
              </label>
              <button type="button" className="ap-note-del" onClick={() => remove(n)} aria-label={`${n.title} notunu sil`}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="ap-error">{error}</p>}
    </section>
  );
}
