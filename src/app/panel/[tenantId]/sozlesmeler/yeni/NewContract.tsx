"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ContractableReservation } from "@/lib/venue-contracts";
import { EVENT_TYPES } from "@/lib/venue-quote";
import { DOC_TYPES, docTypeLabel } from "@/lib/contract-layout";
import { StatusChip, TL, dayTr } from "../actions";

type Tpl = { id: string; title: string; docType: string; eventType: string | null; isDefault: boolean; version: number };

export function NewContract({ tenantId, reservations, templates, defaultMethod, preselect, isOwner }: {
  tenantId: string; reservations: ContractableReservation[]; templates: Tpl[]; defaultMethod: "dijital" | "islak"; preselect: string | null; isOwner: boolean;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [rid, setRid] = useState<string>(preselect && reservations.some((r) => r.id === preselect) ? preselect : "");
  const [tplId, setTplId] = useState("");
  const [method, setMethod] = useState(defaultMethod);
  const [tc, setTc] = useState("");
  const [addr, setAddr] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const sel = reservations.find((r) => r.id === rid) ?? null;
  const typeKey = sel ? EVENT_TYPES.find((t) => t.label === sel.eventType)?.key ?? "dugun" : null;
  // Teklif aşamasındaki rezervasyona yalnızca teklif belgesi hazırlanır.
  const usable = sel?.stage === "teklif" ? templates.filter((t) => t.docType === "teklif") : templates;
  const autoTpl = useMemo(() => {
    if (!typeKey) return null;
    if (sel?.stage === "teklif") return usable[0] ?? null;
    const main = usable.filter((t) => t.docType === "sozlesme");
    return main.find((t) => t.eventType === typeKey && t.isDefault) ?? main.find((t) => t.eventType === typeKey) ?? main.find((t) => t.isDefault) ?? main[0] ?? usable[0] ?? null;
  }, [typeKey, usable, sel?.stage]);
  const chosenTpl = usable.find((t) => t.id === tplId) ?? autoTpl;
  const blocked = chosenTpl?.docType === "sozlesme" && Boolean(sel?.contractStatus);
  const list = reservations.filter((r) => !q.trim() || `${r.coupleName} ${r.contractNo ?? ""} ${r.phone ?? ""}`.toLocaleLowerCase("tr-TR").includes(q.trim().toLocaleLowerCase("tr-TR")));

  async function create() {
    if (!sel) return;
    setBusy(true); setErr("");
    const r = await fetch(`/api/tenants/${tenantId}/venue/contracts`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ reservationId: sel.id, templateId: chosenTpl?.id, signMethod: method, customerTc: tc, customerAddress: addr }) });
    const d = (await r.json().catch(() => ({}))) as { id?: string; error?: string; fields?: string[] };
    setBusy(false);
    if (!r.ok) {
      setErr(d.error === "contract_exists" ? "Bu rezervasyonun açık bir sözleşmesi var." : d.fields?.includes("customerTc") ? "T.C. kimlik numarası geçersiz." : d.fields?.includes("customerPhone") ? "Rezervasyonda geçerli cep telefonu yok; önce rezervasyona telefon ekleyin." : d.fields?.includes("templateId") ? "Yayınlanmış bir şablon seçin." : "Sözleşme oluşturulamadı.");
      return;
    }
    router.push(`/panel/${tenantId}/sozlesmeler/${d.id}`);
  }

  return (
    <div className="ctr-new">
      <section className="dr-sec">
        <h2 className="dr-sec__title">1. Rezervasyon <span className="dr-sec__meta">{reservations.length} rezervasyon</span></h2>
        <input className="ap-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Çift adı, telefon ya da sözleşme no ile ara" aria-label="Rezervasyon ara" />
        {list.length === 0 ? <p className="ca-muted">Uygun rezervasyon yok. Seanslı takvimde rezervasyonu ön rezervasyon ya da kesin aşamasına getirin.</p> : (
          <ul className="ctr-pick">
            {list.map((r) => (
              <li key={r.id}>
                <label className={`ctr-pick__row${rid === r.id ? " is-on" : ""}${r.contractStatus ? " is-has" : ""}`}>
                  <input type="radio" name="res" checked={rid === r.id} onChange={() => { setRid(r.id); setTplId(""); }} />
                  <span className="ctr-pick__main"><b>{r.coupleName}</b><small>{dayTr(r.date)} · {r.slot === "gece" ? "Gece" : "Gündüz"} · {r.hall} · {r.eventType}{r.stage === "teklif" ? " · teklif aşamasında" : ""}</small></span>
                  <span className="ctr-pick__end">{r.contractStatus ? <><StatusChip status={r.contractStatus} /><Link href={`/panel/${tenantId}/sozlesmeler/${r.contractId}`}>Aç</Link></> : <b>{TL(r.priceTl)}</b>}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>

      {sel && (
        <>
          <section className="dr-sec">
            <h2 className="dr-sec__title">2. Belge ve imza yöntemi</h2>
            <div className="rv-grid">
              <label className="ap-field">Şablon
                <select className="ap-input" value={chosenTpl?.id ?? ""} onChange={(e) => setTplId(e.target.value)}>
                  {DOC_TYPES.filter((d) => usable.some((t) => t.docType === d.key)).map((d) => (
                    <optgroup key={d.key} label={d.label}>{usable.filter((t) => t.docType === d.key).map((t) => <option key={t.id} value={t.id}>{t.title} · sürüm {t.version}{t.id === autoTpl?.id ? " (önerilen)" : ""}</option>)}</optgroup>
                  ))}
                </select>
              </label>
            </div>
            {sel.stage === "teklif" && <p className="rv-hint">Bu rezervasyon teklif aşamasında; yalnızca teklif belgesi hazırlanabilir. Sözleşme için önce rezervasyona çevirin.</p>}
            {sel.stage === "teklif" && usable.length === 0 && <p className="rv-msg">Yayınlanmış bir teklif şablonu yok.{isOwner && <> <Link href={`/panel/${tenantId}/sablonlarim`}>Şablonlarım</Link> sayfasından &quot;Fiyat Teklifi&quot; şablonunu ekleyin.</>}</p>}
            {blocked && <p className="rv-msg">Bu rezervasyonun açık bir sözleşmesi var. Değişiklik için o sözleşmeden revizyon oluşturun ya da protokol / ek belgesi seçin.</p>}
            {templates.length === 0 && <p className="ca-muted">Yayınlanmış şablon yok.{isOwner && <> <Link href={`/panel/${tenantId}/sablonlarim`}>Şablonlarım</Link></>}</p>}
            <div className="ctr-methods" role="radiogroup" aria-label="İmza yöntemi">
              <label className={`rv-opt${method === "dijital" ? " is-on" : ""}`}><input type="radio" checked={method === "dijital"} onChange={() => setMethod("dijital")} />
                <span className="rv-opt__main"><b>Dijital imza</b></span><small>Müşteriye süreli bağlantı gönderilir; okuyup ekranda imzalar. İşletme yetkilisi panelden imzalar.</small></label>
              <label className={`rv-opt${method === "islak" ? " is-on" : ""}`}><input type="radio" checked={method === "islak"} onChange={() => setMethod("islak")} />
                <span className="rv-opt__main"><b>Islak imza</b></span><small>PDF yazdırılır, elle imzalanır; taranmış belge sisteme yüklenir.</small></label>
            </div>
          </section>
          {chosenTpl?.docType !== "teklif" && (!sel.hasTc || !sel.hasAddress) && (
            <section className="dr-sec">
              <h2 className="dr-sec__title">3. Eksik müşteri bilgisi <span className="dr-sec__meta">İsteğe bağlı · müşteri kartına kaydedilir</span></h2>
              <div className="rv-grid">
                {!sel.hasTc && <label className="ap-field">T.C. kimlik no<input className="ap-input" value={tc} onChange={(e) => setTc(e.target.value.replace(/\D/g, "").slice(0, 11))} inputMode="numeric" autoComplete="off" placeholder="11 hane" /></label>}
                {!sel.hasAddress && <label className="ap-field rv-wide">Adres<input className="ap-input" value={addr} onChange={(e) => setAddr(e.target.value)} maxLength={300} placeholder="Açık adres" /></label>}
              </div>
            </section>
          )}
          {err && <p role="alert" className="rv-msg">{err}</p>}
          <div className="ctr-new__foot">
            <p className="ca-muted">Müşteri, organizasyon ve ödeme bilgileri rezervasyondan aktarılır ve sözleşmede o anki hâliyle saklanır. Taslakken verileri yenileyebilirsiniz.</p>
            <button type="button" className="btn btn--primary" disabled={busy || !chosenTpl || !sel.phone || blocked} onClick={create}>Taslak {chosenTpl ? docTypeLabel(chosenTpl.docType).toLocaleLowerCase("tr-TR") : "belge"} oluştur</button>
          </div>
        </>
      )}
    </div>
  );
}
