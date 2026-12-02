"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { InstallmentPlan as Plan, InstallmentStatus } from "@/lib/installments";

// Taksit planı (Stitch "Mobil Müşteri Finans & Taksit"): dilimler vade sırasıyla, kasaya giren ödemelerden otomatik düşülür.

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(n);
const DAY = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" });
const day = (d: string) => DAY.format(new Date(`${d}T12:00:00+03:00`));
const todayIst = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const daysTo = (d: string) => Math.round((new Date(`${d}T12:00:00+03:00`).getTime() - new Date(`${todayIst()}T12:00:00+03:00`).getTime()) / 86400000);
const LABEL: Record<InstallmentStatus, string> = { odendi: "Ödendi", kismi: "Kısmen ödendi", bekliyor: "Bekliyor", gecikti: "Gecikti" };
const METHOD: Record<string, string> = { nakit: "Nakit", kart: "Kart", havale: "Havale" };

type Row = { key: number; title: string; dueDate: string; amountTl: string };

export function InstallmentPlan({ tenantId, phone, name, plan, canEdit, maskPhones, onCollect, payAccount = null }: {
  tenantId: string; phone: string; name: string; plan: Plan | null; canEdit: boolean; maskPhones: boolean; onCollect: () => void;
  payAccount?: { iban: string; holder: string; bank: string } | null;
}) {
  const router = useRouter();
  const [data, setData] = useState<Plan | null>(plan);
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const items = data?.items ?? [];
  const pct = data && data.totalTl > 0 ? Math.round((data.coveredTl / data.totalTl) * 100) : 0;
  const done = items.filter((i) => i.status === "odendi").length;

  let nextKey = 1;
  const startEdit = () => {
    const base = items.length
      ? items.map((i) => ({ key: nextKey++, title: i.title, dueDate: i.dueDate, amountTl: String(i.amountTl) }))
      : [{ key: nextKey++, title: "Kapora", dueDate: todayIst(), amountTl: "" }];
    setRows(base); setError(null); setEditing(true);
  };
  const addRow = () => setRows((r) => [...r, { key: Math.max(0, ...r.map((x) => x.key)) + 1, title: `${r.length + 1}. dilim`, dueDate: r.at(-1)?.dueDate ?? todayIst(), amountTl: "" }]);
  // Toplamı girilen tutarı, mevcut satırlara eşit (kuruş farkı son satıra) böler.
  const split = () => {
    const total = Number(window.prompt("Plan toplamı (TL)", data?.totalTl ? String(data.totalTl) : "")?.replace(",", "."));
    if (!Number.isFinite(total) || total <= 0 || rows.length === 0) return;
    const each = Math.floor((total / rows.length) * 100) / 100;
    setRows((r) => r.map((x, i) => ({ ...x, amountTl: String(i === r.length - 1 ? Math.round((total - each * (r.length - 1)) * 100) / 100 : each) })));
  };
  const sum = rows.reduce((a, r) => a + (Number(r.amountTl.replace(",", ".")) || 0), 0);

  async function save() {
    setBusy(true); setError(null);
    const res = await fetch(`/api/tenants/${tenantId}/customers/${phone}/installments`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: rows.map((r) => ({ title: r.title, dueDate: r.dueDate, amountTl: r.amountTl })) }),
    });
    setBusy(false);
    if (!res.ok) { setError("Plan kaydedilemedi. Her dilimde ad, vade ve sıfırdan büyük tutar olmalı."); return; }
    setData((await res.json()) as Plan);
    setEditing(false);
    router.refresh();
  }

  const remind = (i: Plan["items"][number]) => {
    const left = i.amountTl - i.paidTl;
    const iban = payAccount ? `\n\nHavale/EFT: ${payAccount.iban.replace(/(.{4})/g, "$1 ").trim()}\nAlıcı: ${payAccount.holder}${payAccount.bank ? ` (${payAccount.bank})` : ""}` : "";
    const text = `Merhaba ${name.split(" ")[0] || ""}, ${i.title} için ${day(i.dueDate)} vadeli ${TL(left)} ödemenizi hatırlatmak isteriz.${iban}`;
    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  };

  return (
    <section className="ks-card ip">
      <header className="cd-card__head">
        <span className="cd-ico" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6h16M4 12h16M4 18h10" /></svg></span>
        <div><h2>Ödeme ve taksit planı</h2><p>{items.length ? `${done}/${items.length} dilim ödendi · ödemeler vade sırasıyla düşülür` : "Kapora ve ara ödemeleri vadeleriyle planlayın"}</p></div>
        {canEdit && !editing && <button type="button" className="btn btn--ghost btn--sm" onClick={startEdit}>{items.length ? "Planı düzenle" : "Plan oluştur"}</button>}
      </header>

      {!editing && data && items.length > 0 && (
        <>
          <div className="ip-sum">
            <div><span>Plan toplamı</span><strong>{TL(data.totalTl)}</strong></div>
            <div><span>Ödenen</span><strong className="ks-in">{TL(data.coveredTl)}</strong></div>
            <div><span>Kalan</span><strong className={data.remainingTl > 0 ? "is-due" : ""}>{TL(data.remainingTl)}</strong></div>
          </div>
          <div className="cd-progress"><span>Tahsilat ilerlemesi</span><b>%{pct}</b><span className="cr-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span></div>
          <ol className="ip-list">
            {items.map((i, n) => {
              const left = Math.round((i.amountTl - i.paidTl) * 100) / 100;
              const dd = daysTo(i.dueDate);
              const isNext = data.nextDue?.id === i.id;
              return (
                <li key={i.id} className={`ip-item is-${i.status}${isNext ? " is-next" : ""}`}>
                  <span className="ip-item__no" aria-hidden="true">{i.status === "odendi" ? "✓" : n + 1}</span>
                  <div className="ip-item__body">
                    <div className="ip-item__top"><strong>{i.title}</strong><b>{TL(i.amountTl)}</b></div>
                    <div className="ip-item__meta">
                      <span>Vade: {day(i.dueDate)}</span>
                      <span className={`ip-chip is-${i.status}`}>
                        {i.status === "odendi" ? LABEL.odendi
                          : i.status === "gecikti" ? `Gecikti (${-dd} gün)`
                          : i.status === "kismi" ? `${TL(i.paidTl)} ödendi`
                          : dd === 0 ? "Bugün" : `Bekliyor (${dd} gün kaldı)`}
                      </span>
                    </div>
                    {isNext && left > 0 && (
                      <div className="ip-item__acts">
                        {!maskPhones && <a className="btn btn--ghost btn--sm" href={remind(i)} target="_blank" rel="noopener noreferrer">WhatsApp ile hatırlat</a>}
                        <button type="button" className="btn btn--primary btn--sm" onClick={onCollect}>Şimdi tahsil et · {TL(left)}</button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="ip-foot">
            Kasaya giren toplam ödeme: <b>{TL(data.receivedTl)}</b>
            {data.lastPayment && <> · Son ödeme: {DAY.format(new Date(data.lastPayment.at))} ({TL(data.lastPayment.amountTl)} {METHOD[data.lastPayment.method] ?? data.lastPayment.method})</>}
          </p>
        </>
      )}

      {!editing && (!data || items.length === 0) && <p className="ca-muted">Henüz taksit planı yok.{canEdit ? " Kapora, ara ödemeler ve kalan bakiye için vadeli dilimler ekleyin; ödemeler girildikçe dilimler kendiliğinden kapanır." : ""}</p>}

      {editing && (
        <div className="ip-edit">
          {rows.map((r, n) => (
            <div key={r.key} className="ip-edit__row">
              <label className="ap-field">{n + 1}. dilim adı<input className="ap-input" value={r.title} maxLength={80} onChange={(e) => setRows((x) => x.map((y) => (y.key === r.key ? { ...y, title: e.target.value } : y)))} /></label>
              <label className="ap-field">Vade<input className="ap-input" type="date" value={r.dueDate} onChange={(e) => setRows((x) => x.map((y) => (y.key === r.key ? { ...y, dueDate: e.target.value } : y)))} /></label>
              <label className="ap-field">Tutar (TL)<input className="ap-input" inputMode="decimal" value={r.amountTl} placeholder="0" onChange={(e) => setRows((x) => x.map((y) => (y.key === r.key ? { ...y, amountTl: e.target.value } : y)))} /></label>
              <button type="button" className="ap-icon-btn ap-icon-btn--box" aria-label={`${n + 1}. dilimi kaldır`} onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}>✕</button>
            </div>
          ))}
          <div className="ip-edit__tools">
            <button type="button" className="btn btn--ghost btn--sm" onClick={addRow} disabled={rows.length >= 24}>+ Dilim ekle</button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={split} disabled={rows.length === 0}>Toplamı eşit böl</button>
            <span className="ip-edit__sum">Toplam: <b>{TL(sum)}</b></span>
          </div>
          {error && <p role="alert" className="ap-error">{error}</p>}
          <div className="ip-edit__foot">
            <button type="button" className="btn btn--ghost" onClick={() => setEditing(false)}>Vazgeç</button>
            <button type="button" className="btn btn--primary" disabled={busy} onClick={save}>{busy ? "Kaydediliyor…" : rows.length === 0 ? "Planı sil" : "Planı kaydet"}</button>
          </div>
        </div>
      )}
    </section>
  );
}
