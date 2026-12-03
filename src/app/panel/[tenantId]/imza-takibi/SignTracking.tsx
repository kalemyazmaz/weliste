"use client";

import Link from "next/link";
import type { ContractListRow } from "@/lib/venue-contracts";
import { ContractMenu, METHOD_LABEL, StatusChip, TL, dayTr } from "../sozlesmeler/actions";

function expiry(c: ContractListRow): { text: string; tone: string } {
  if (c.signMethod === "islak") return { text: "Taranmış belge bekleniyor", tone: "muted" };
  if (!c.signExpiresAt) return { text: c.signedParties.includes("musteri") ? "Müşteri imzaladı" : "Bağlantı yok", tone: "muted" };
  const days = Math.ceil((new Date(c.signExpiresAt).getTime() - Date.now()) / 86400000);
  return days < 0 ? { text: "Bağlantı süresi doldu", tone: "danger" } : { text: days === 0 ? "Bugün sona eriyor" : `${days} gün kaldı`, tone: days <= 2 ? "warn" : "ok" };
}

export function SignTracking({ tenantId, waiting, recent }: { tenantId: string; waiting: ContractListRow[]; recent: ContractListRow[] }) {
  const Row = ({ c }: { c: ContractListRow }) => {
    const e = expiry(c);
    const parties = c.signMethod === "dijital" ? [["musteri", "Müşteri"], ["isletme", "İşletme"]] as const : [];
    return (
      <li className="ctk-row">
        <span className="ctk-main"><Link href={`/panel/${tenantId}/sozlesmeler/${c.id}`}><b>{c.customerName}</b></Link><small>No {c.no} · {c.eventType} {dayTr(c.eventDate)} · {TL(c.totalTl)}</small></span>
        <span className="ctk-sig">
          <small>{METHOD_LABEL[c.signMethod]}{c.sentAt ? ` · gönderim ${dayTr(c.sentAt)}` : ""}</small>
          <span className="ctk-parties">{parties.map(([k, l]) => <span key={k} className={c.signedParties.includes(k) ? "is-on" : ""}>{c.signedParties.includes(k) ? "✓" : "○"} {l}</span>)}</span>
        </span>
        <span className={`ctr-chip ctr-chip--${e.tone}`}>{e.text}</span>
        <StatusChip status={c.status} />
        <ContractMenu tenantId={tenantId} c={c} compact />
      </li>
    );
  };
  return (
    <div className="ctk">
      <section className="dr-sec">
        <h2 className="dr-sec__title">İmza bekleyenler <span className="dr-sec__meta">{waiting.length}</span></h2>
        {waiting.length === 0 ? <p className="ca-muted">İmza bekleyen sözleşme yok.</p> : <ul className="ctk-list">{waiting.map((c) => <Row key={c.id} c={c} />)}</ul>}
        <p className="rv-hint">Süresi dolan ya da kaybolan bağlantı için İşlemler menüsünden &quot;İmza bağlantısını yeniden gönder&quot;i seçin; eski bağlantı geçersiz olur.</p>
      </section>
      <section className="dr-sec">
        <h2 className="dr-sec__title">Son 30 günde imzalananlar <span className="dr-sec__meta">{recent.length}</span></h2>
        {recent.length === 0 ? <p className="ca-muted">Kayıt yok.</p> : <ul className="ctk-list">{recent.map((c) => <Row key={c.id} c={c} />)}</ul>}
      </section>
    </div>
  );
}
