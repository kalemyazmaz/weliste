"use client";

import { useCallback, useEffect, useState } from "react";
import type { Ticket, TicketMessage } from "@/lib/support";
import { Msg, useAdmin } from "../admin-client";
import { DT } from "../fmt";

const STATUS: Record<string, string> = { open: "Açık", answered: "Yanıtlandı", waiting: "Firmadan yanıt bekleniyor", closed: "Kapatıldı" };
const TONE: Record<string, string> = { open: "warn", answered: "ok", waiting: "info", closed: "bad" };
const CAT: Record<string, string> = { genel: "Genel", teknik: "Teknik", odeme: "Ödeme / üyelik", oneri: "Öneri" };
const PRI: Record<string, string> = { dusuk: "Düşük", normal: "Normal", yuksek: "Yüksek" };

export function SupportDesk({ tickets, initial }: { tickets: Ticket[]; initial: string | null }) {
  const { busy, msg, run } = useAdmin();
  const [f, setF] = useState("active");
  const [sel, setSel] = useState<string | null>(initial);
  const [detail, setDetail] = useState<{ ticket: Ticket; messages: TicketMessage[] } | null>(null);
  const [reply, setReply] = useState("");
  const load = useCallback(async (id: string) => {
    const r = await fetch(`/api/admin/tickets/${id}`);
    setDetail(r.ok ? await r.json() : null);
  }, []);
  useEffect(() => { if (sel) void load(sel); else setDetail(null); }, [sel, load]);
  const rows = tickets.filter((t) => (f === "active" ? t.status !== "closed" : f === "all" || t.status === f));

  async function act(body: Record<string, unknown>, ok: string) {
    if (!sel) return;
    const res = await run("t", `/api/admin/tickets/${sel}`, "PATCH", body, ok);
    if (res) { setReply(""); void load(sel); }
  }

  return (
    <div className="adm-grid2">
      <section className="adm-card">
        <div className="adm-tabs">
          {([["active", "Açık olanlar"], ["open", "Yanıt bekleyen"], ["closed", "Kapatılan"], ["all", "Tümü"]] as const).map(([k, l]) => <button key={k} type="button" className={f === k ? "is-on" : ""} aria-pressed={f === k} onClick={() => setF(k)}>{l}</button>)}
        </div>
        {rows.length === 0 ? <p className="adm-empty">Talep yok.</p> : (
          <ul className="adm-list">
            {rows.map((t) => (
              <li key={t.id} style={sel === t.id ? { background: "var(--subtle)", borderRadius: 10, padding: "10px" } : undefined}>
                <button type="button" className="ae-link" style={{ textAlign: "left", textDecoration: "none" }} onClick={() => setSel(t.id)}><strong>{t.subject}</strong></button>
                <span className={`adm-pill adm-pill--${TONE[t.status]}`}>{STATUS[t.status]}</span>
                <span className="adm-muted" style={{ flexBasis: "100%" }}>{t.tenantName} · {CAT[t.category]} · {PRI[t.priority]} öncelik · {DT(t.updatedAt)} · {t.messageCount} mesaj</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="adm-card" aria-live="polite">
        {!detail ? <p className="adm-empty">Soldan bir talep seçin.</p> : (
          <>
            <header><h2>{detail.ticket.subject}</h2><span className={`adm-pill adm-pill--${TONE[detail.ticket.status]}`}>{STATUS[detail.ticket.status]}</span></header>
            <p className="adm-muted" style={{ margin: 0 }}>{detail.ticket.tenantName} · {detail.ticket.userEmail} · {CAT[detail.ticket.category]} · açılış {DT(detail.ticket.createdAt)}</p>
            <div className="adm-thread">
              {detail.messages.map((m) => <div key={m.id} className={`adm-msgbox${m.fromAdmin ? " is-admin" : ""}`}><small>{m.fromAdmin ? `Weliste destek · ${m.authorEmail}` : m.authorEmail} · {DT(m.createdAt)}</small>{m.body}</div>)}
            </div>
            <Msg msg={msg} />
            <form className="adm-form" onSubmit={(e) => { e.preventDefault(); void act({ body: reply }, "Yanıt gönderildi."); }}>
              <label className="adm-field">Yanıt<textarea value={reply} maxLength={4000} onChange={(e) => setReply(e.target.value)} placeholder="Firmaya yanıtınız…" /></label>
              <div className="acts" style={{ justifyContent: "flex-start" }}>
                <button className="adm-btn adm-btn--primary" disabled={busy === "t" || reply.trim().length < 2}>Yanıtla</button>
                <button type="button" className="adm-btn" disabled={busy === "t" || reply.trim().length < 2} onClick={() => void act({ body: reply, status: "waiting" }, "Yanıt gönderildi; firmadan yanıt bekleniyor.")}>Yanıtla ve firmayı beklet</button>
                {detail.ticket.status !== "closed"
                  ? <button type="button" className="adm-btn adm-btn--danger" disabled={busy === "t"} onClick={() => void act({ status: "closed", ...(reply.trim() ? { body: reply } : {}) }, "Talep kapatıldı.")}>Kapat</button>
                  : <button type="button" className="adm-btn" disabled={busy === "t"} onClick={() => void act({ status: "open" }, "Talep yeniden açıldı.")}>Yeniden aç</button>}
              </div>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
