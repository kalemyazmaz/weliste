"use client";

import { useCallback, useEffect, useState } from "react";
import type { Ticket, TicketMessage } from "@/lib/support";

const STATUS: Record<string, string> = { open: "Yanıt bekliyor", answered: "Yanıtlandı", waiting: "Sizden yanıt bekleniyor", closed: "Kapatıldı" };
const CAT: Record<string, string> = { genel: "Genel", teknik: "Teknik sorun", odeme: "Ödeme / üyelik", oneri: "Öneri" };
const DT = (iso: string) => new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" }).format(new Date(iso));

export function SupportClient({ tenantId, initial, contact }: { tenantId: string; initial: Ticket[]; contact: { email: string; phone: string } }) {
  const base = `/api/tenants/${tenantId}/support`;
  const [tickets, setTickets] = useState(initial);
  const [sel, setSel] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ ticket: Ticket; messages: TicketMessage[] } | null>(null);
  const [creating, setCreating] = useState(initial.length === 0);
  const [form, setForm] = useState({ subject: "", category: "genel", priority: "normal", body: "" });
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const refresh = useCallback(async () => { const r = await fetch(base); if (r.ok) setTickets((await r.json()).items); }, [base]);
  const load = useCallback(async (id: string) => { const r = await fetch(`${base}/${id}`); setDetail(r.ok ? await r.json() : null); }, [base]);
  useEffect(() => { if (sel) void load(sel); }, [sel, load]);

  async function create(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    const r = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.status === 429 ? "Çok sayıda açık talebiniz var; önce mevcutları kapatın." : "Talep gönderilemedi. Konu ve mesajı kontrol edin." }); return; }
    const { id } = await r.json();
    setForm({ subject: "", category: "genel", priority: "normal", body: "" }); setCreating(false);
    setMsg({ ok: true, text: "Talebiniz alındı. Yanıtımız bu sayfada görünecek." });
    await refresh(); setSel(id);
  }
  async function send(close = false) {
    if (!sel) return;
    setBusy(true); setMsg(null);
    const r = await fetch(`${base}/${sel}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(close ? { close: true } : { body: reply }) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: "Gönderilemedi." }); return; }
    setReply(""); await Promise.all([load(sel), refresh()]);
  }

  return (
    <div className="adm-grid2">
      <section className="adm-card">
        <header><h2>Talepleriniz</h2><button type="button" className="adm-btn adm-btn--primary" onClick={() => { setCreating(true); setSel(null); setDetail(null); }}>+ Yeni talep</button></header>
        {(contact.email || contact.phone) && <p className="adm-muted" style={{ margin: 0 }}>Acil durumlar için: {[contact.email, contact.phone].filter(Boolean).join(" · ")}</p>}
        {tickets.length === 0 ? <p className="adm-muted">Henüz talep yok.</p> : (
          <ul className="adm-list">
            {tickets.map((t) => (
              <li key={t.id} style={sel === t.id ? { background: "var(--subtle)", borderRadius: 10, padding: 10 } : undefined}>
                <button type="button" className="ae-link" style={{ textAlign: "left", textDecoration: "none" }} onClick={() => { setCreating(false); setSel(t.id); }}><strong>{t.subject}</strong></button>
                <span className={`adm-pill adm-pill--${t.status === "answered" || t.status === "waiting" ? "ok" : t.status === "closed" ? "bad" : "warn"}`}>{STATUS[t.status]}</span>
                <span className="adm-muted" style={{ flexBasis: "100%" }}>{CAT[t.category]} · {DT(t.updatedAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="adm-card" aria-live="polite">
        {msg && <p role={msg.ok ? "status" : "alert"} className={`adm-msg ${msg.ok ? "adm-msg--ok" : "adm-msg--err"}`}>{msg.text}</p>}
        {creating ? (
          <form className="adm-form" onSubmit={create}>
            <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Yeni destek talebi</h2>
            <label className="adm-field">Konu<input required minLength={3} maxLength={150} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></label>
            <div className="row">
              <label className="adm-field">Kategori<select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{Object.entries(CAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="adm-field">Öncelik<select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}><option value="dusuk">Düşük</option><option value="normal">Normal</option><option value="yuksek">Yüksek</option></select></label>
            </div>
            <label className="adm-field">Mesaj<textarea required minLength={2} maxLength={4000} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="Sorunu veya isteğinizi yazın…" /></label>
            <div><button className="adm-btn adm-btn--lg adm-btn--primary" disabled={busy}>{busy ? "Gönderiliyor…" : "Talebi gönder"}</button></div>
          </form>
        ) : !detail ? <p className="adm-empty">Bir talep seçin ya da yeni talep açın.</p> : (
          <>
            <header><h2>{detail.ticket.subject}</h2><span className="adm-pill">{STATUS[detail.ticket.status]}</span></header>
            <div className="adm-thread">
              {detail.messages.map((m) => <div key={m.id} className={`adm-msgbox${m.fromAdmin ? " is-admin" : ""}`}><small>{m.fromAdmin ? "Weliste destek" : m.authorEmail} · {DT(m.createdAt)}</small>{m.body}</div>)}
            </div>
            {detail.ticket.status !== "closed" ? (
              <form className="adm-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
                <label className="adm-field">Yanıtınız<textarea value={reply} maxLength={4000} onChange={(e) => setReply(e.target.value)} /></label>
                <div className="acts" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button className="adm-btn adm-btn--primary" disabled={busy || reply.trim().length < 2}>Gönder</button>
                  <button type="button" className="adm-btn" disabled={busy} onClick={() => { if (confirm("Talep kapatılsın mı?")) void send(true); }}>Sorun çözüldü, kapat</button>
                </div>
              </form>
            ) : <p className="adm-muted">Bu talep kapatıldı. Yeni bir sorun için yeni talep açın.</p>}
          </>
        )}
      </section>
    </div>
  );
}
