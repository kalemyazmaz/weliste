"use client";

import { useState } from "react";
import Link from "next/link";
import type { ContractableReservation, ContractListRow } from "@/lib/venue-contracts";
import { NewContract } from "./yeni/NewContract";
import { EVENT_TYPES } from "@/lib/venue-quote";
import { DOC_TYPES, docTypeLabel } from "@/lib/contract-layout";
import { ContractMenu, METHOD_LABEL, STATUS_LABEL, StatusChip, TL, dayTr } from "./actions";

type F = { bas: string; bit: string; q: string; tur: string; imza: string; durum: string; belge: string };

// Sözleşme listesi: filtreler (tarih aralığı, müşteri, organizasyon türü, imza ve sözleşme durumu) ve satır işlemleri.
type Create = { open: boolean; preselect: string | null; reservations: ContractableReservation[]; templates: Array<{ id: string; title: string; docType: string; eventType: string | null; isDefault: boolean; version: number }>; defaultMethod: "dijital" | "islak"; isOwner: boolean };

export function ContractList({ tenantId, items, filter, create }: { tenantId: string; items: ContractListRow[]; filter: F; create: Create }) {
  const active = Object.values(filter).some(Boolean);
  const [creating, setCreating] = useState(create.open);
  return (
    <div className="ctr">
      <div className="ctr-top">
        <p className="ca-muted">{items.length} belge{active ? " (filtreli)" : ""}</p>
        <button type="button" className={creating ? "btn btn--ghost" : "btn btn--primary"} aria-expanded={creating} onClick={() => setCreating(!creating)}>{creating ? "Vazgeç" : "+ Sözleşme oluştur"}</button>
      </div>
      {creating && (
        <section className="ctr-create" aria-label="Sözleşme oluştur">
          <h2>Yeni sözleşme</h2>
          <NewContract tenantId={tenantId} reservations={create.reservations} templates={create.templates} defaultMethod={create.defaultMethod} preselect={create.preselect} isOwner={create.isOwner} />
        </section>
      )}
      <form className="ctr-filter" method="get">
        <label className="ap-field">Müşteri / no<input className="ap-input" name="q" defaultValue={filter.q} placeholder="Ad, telefon ya da sözleşme no" /></label>
        <label className="ap-field">Organizasyon başlangıç<input className="ap-input" type="date" name="bas" defaultValue={filter.bas} /></label>
        <label className="ap-field">Bitiş<input className="ap-input" type="date" name="bit" defaultValue={filter.bit} /></label>
        <label className="ap-field">Belge türü<select className="ap-input" name="belge" defaultValue={filter.belge}><option value="">Tümü</option>{DOC_TYPES.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}</select></label>
        <label className="ap-field">Organizasyon türü<select className="ap-input" name="tur" defaultValue={filter.tur}><option value="">Tümü</option>{EVENT_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select></label>
        <label className="ap-field">İmza<select className="ap-input" name="imza" defaultValue={filter.imza}><option value="">Tümü</option><option value="bekliyor">İmza bekleyen</option><option value="imzali">İmzalı</option><option value="dijital">Dijital</option><option value="islak">Islak imza</option></select></label>
        <label className="ap-field">Durum<select className="ap-input" name="durum" defaultValue={filter.durum}><option value="">Tümü</option>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <div className="ctr-filter__acts"><button type="submit" className="btn btn--primary btn--sm">Filtrele</button>{active && <Link className="btn btn--ghost btn--sm" href={`/panel/${tenantId}/sozlesmeler`}>Temizle</Link>}</div>
      </form>

      {items.length === 0 ? (
        <div className="ctr-empty"><p>{active ? "Filtreye uyan sözleşme yok." : "Henüz sözleşme yok."}</p>{!active && <p className="ca-muted">Kesinleşmiş bir rezervasyondan tek tıkla sözleşme oluşturabilirsiniz.</p>}</div>
      ) : (
        <div className="ctr-table" role="table" aria-label="Sözleşmeler">
          <div className="ctr-tr ctr-thead" role="row">
            <span role="columnheader">Sözleşme no</span><span role="columnheader">Müşteri</span><span role="columnheader">Organizasyon</span>
            <span role="columnheader">Bedel</span><span role="columnheader">İmza</span><span role="columnheader">Durum</span><span role="columnheader">Oluşturma</span><span role="columnheader"><span className="sr-only">İşlemler</span></span>
          </div>
          {items.map((c) => (
            <div key={c.id} className={`ctr-tr${c.superseded ? " is-old" : ""}`} role="row">
              <span role="cell" className="ctr-no"><Link href={`/panel/${tenantId}/sozlesmeler/${c.id}`}>{c.no}</Link><small>{docTypeLabel(c.docType)}{c.superseded ? " · revize edildi" : ""}</small></span>
              <span role="cell" className="ctr-who"><strong>{c.customerName}</strong><small>{c.customerPhone.startsWith("90") ? `0${c.customerPhone.slice(2)}` : c.customerPhone}</small></span>
              <span role="cell" className="ctr-ev"><strong>{c.eventType}</strong><small>{dayTr(c.eventDate)}</small></span>
              <span role="cell" className="ctr-money">{TL(c.totalTl)}</span>
              <span role="cell"><small className="ctr-method">{METHOD_LABEL[c.signMethod]}{c.signMethod === "dijital" && c.signedParties.length > 0 && c.status === "kismen_imzalandi" ? ` · ${c.signedParties.includes("musteri") ? "müşteri" : "işletme"} imzaladı` : ""}</small></span>
              <span role="cell"><StatusChip status={c.status} /></span>
              <span role="cell" className="ctr-date">{dayTr(c.createdAt)}</span>
              <span role="cell" className="ctr-act"><ContractMenu tenantId={tenantId} c={c} compact /></span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
