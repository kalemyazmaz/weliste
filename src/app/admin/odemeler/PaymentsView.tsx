"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { PlatformPayment } from "@/lib/admin-billing";
import { Msg, useAdmin } from "../admin-client";
import { DAY, TL, today, addDays, addMonths } from "../fmt";

const METHOD: Record<string, string> = { havale: "Havale / EFT", kart: "Kredi kartı", nakit: "Nakit", diger: "Diğer" };
type T = { id: string; name: string; plan: string; planEndsAt: string | null };
type P = { id: string; name: string; priceTl: number; commissionPct: number };
type C = { code: string; title: string; discountType: "percent" | "amount"; discountValue: number; packages: string[] };

export function PaymentsView({ payments, tenants, packages, campaigns, focus }: { payments: PlatformPayment[]; tenants: T[]; packages: P[]; campaigns: C[]; focus: string | null }) {
  const { busy, msg, run } = useAdmin();
  const [open, setOpen] = useState(Boolean(focus));
  const init = (tid: string) => {
    const t = tenants.find((x) => x.id === tid);
    const start = t?.planEndsAt && t.planEndsAt >= today() ? addDays(t.planEndsAt, 1) : today();
    return { tenantId: tid, packageId: t?.plan ?? packages[0]?.id ?? "", periodStart: start, periodEnd: addMonths(start, 1), listTl: String(packages.find((p) => p.id === (t?.plan ?? packages[0]?.id))?.priceTl ?? 0), campaignCode: "", method: "havale", paidOn: today(), note: "", extendSubscription: true };
  };
  const [f, setF] = useState(() => init(focus ?? ""));
  const pkg = packages.find((p) => p.id === f.packageId);
  const camp = campaigns.find((c) => c.code === f.campaignCode);
  const list = Number(f.listTl) || 0;
  const disc = camp ? Math.min(list, camp.discountType === "percent" ? (list * camp.discountValue) / 100 : camp.discountValue) : 0;
  const amount = Math.round((list - disc) * 100) / 100;
  const commission = Math.round(amount * (pkg?.commissionPct ?? 0)) / 100;
  const totals = useMemo(() => payments.filter((p) => p.status === "paid").reduce((s, p) => ({ amount: s.amount + p.amountTl, commission: s.commission + p.commissionTl }), { amount: 0, commission: 0 }), [payments]);
  const tname = (id: string | null) => tenants.find((t) => t.id === id)?.name;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await run("new", "/api/admin/payments", "POST", { ...f, listTl: Number(f.listTl) }, "Ödeme kaydedildi.");
    if (ok) { setOpen(false); setF(init("")); }
  }

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="adm-kpis">
        <div className="adm-kpi"><span>Tahsilat (liste)</span><strong>{TL(totals.amount)}</strong><small>{payments.filter((p) => p.status === "paid").length} ödeme</small></div>
        <div className="adm-kpi"><span>Komisyon</span><strong>{TL(totals.commission)}</strong></div>
        <div className="adm-kpi"><span>İade</span><strong>{payments.filter((p) => p.status === "refunded").length}</strong></div>
      </div>
      <div className="adm-filter">
        {focus ? <p className="adm-muted" style={{ margin: 0 }}>{tname(focus)} ödemeleri · <Link href="/admin/odemeler">tüm ödemeler</Link></p> : <span />}
        <button type="button" className="adm-btn adm-btn--lg adm-btn--primary" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Formu kapat" : "+ Ödeme kaydet"}</button>
      </div>
      <Msg msg={msg} />
      {open && (
        <form className="adm-card adm-form" onSubmit={submit}>
          <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Yeni ödeme</h2>
          <div className="row">
            <label className="adm-field">Firma<select required value={f.tenantId} onChange={(e) => setF(init(e.target.value))}><option value="">Seçin</option>{tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
            <label className="adm-field">Paket<select value={f.packageId} onChange={(e) => setF({ ...f, packageId: e.target.value, listTl: String(packages.find((p) => p.id === e.target.value)?.priceTl ?? 0) })}>{packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="adm-field">Dönem başı<input type="date" required value={f.periodStart} onChange={(e) => setF({ ...f, periodStart: e.target.value })} /></label>
            <label className="adm-field">Dönem sonu<input type="date" required value={f.periodEnd} onChange={(e) => setF({ ...f, periodEnd: e.target.value })} />
              <small><button type="button" className="ae-link" onClick={() => setF({ ...f, periodEnd: addMonths(f.periodStart, 1) })}>1 ay</button> · <button type="button" className="ae-link" onClick={() => setF({ ...f, periodEnd: addMonths(f.periodStart, 12) })}>1 yıl</button></small>
            </label>
          </div>
          <div className="row">
            <label className="adm-field">Liste fiyatı (TL)<input type="number" min={0} step="0.01" value={f.listTl} onChange={(e) => setF({ ...f, listTl: e.target.value })} /></label>
            <label className="adm-field">Kampanya<select value={f.campaignCode} onChange={(e) => setF({ ...f, campaignCode: e.target.value })}><option value="">Yok</option>{campaigns.filter((c) => !c.packages.length || c.packages.includes(f.packageId)).map((c) => <option key={c.code} value={c.code}>{c.code} · {c.discountType === "percent" ? `%${c.discountValue}` : TL(c.discountValue)}</option>)}</select></label>
            <label className="adm-field">Yöntem<select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="adm-field">Ödeme tarihi<input type="date" value={f.paidOn} onChange={(e) => setF({ ...f, paidOn: e.target.value })} /></label>
          </div>
          <label className="adm-field">Not<input value={f.note} maxLength={500} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Dekont no, açıklama…" /></label>
          <label className="adm-check"><input type="checkbox" checked={f.extendSubscription} onChange={(e) => setF({ ...f, extendSubscription: e.target.checked })} />Firmanın üyeliğini bu pakete ve dönem sonuna kadar uzat</label>
          <p className="adm-muted" style={{ margin: 0 }}>Tahsilat: <strong>{TL(amount)}</strong>{disc ? ` (indirim ${TL(disc)})` : ""} · Komisyon %{pkg?.commissionPct ?? 0}: <strong>{TL(commission)}</strong></p>
          <div><button className="adm-btn adm-btn--lg adm-btn--primary" disabled={busy === "new" || !f.tenantId}>{busy === "new" ? "Kaydediliyor…" : "Ödemeyi kaydet"}</button></div>
        </form>
      )}
      <div className="adm-tablewrap">
        <table className="adm-table">
          <thead><tr><th>Tarih</th><th>Firma</th><th>Paket / dönem</th><th className="num">Liste</th><th className="num">İndirim</th><th className="num">Tahsilat</th><th className="num">Komisyon</th><th>Yöntem</th><th /></tr></thead>
          <tbody>
            {payments.length === 0 && <tr><td colSpan={9} className="adm-empty">Henüz ödeme kaydı yok.</td></tr>}
            {payments.map((p) => (
              <tr key={p.id} style={p.status === "refunded" ? { opacity: 0.6 } : undefined}>
                <td style={{ whiteSpace: "nowrap" }}>{DAY(p.paidOn)}</td>
                <td><strong>{p.tenantName}</strong>{p.note && <small>{p.note}</small>}</td>
                <td>{packages.find((x) => x.id === p.packageId)?.name ?? p.packageId}<small>{DAY(p.periodStart)} – {DAY(p.periodEnd)}</small></td>
                <td className="num">{TL(p.listTl)}</td>
                <td className="num">{p.discountTl ? `${TL(p.discountTl)}` : "—"}{p.campaignCode && <small>{p.campaignCode}</small>}</td>
                <td className="num"><strong>{TL(p.amountTl)}</strong>{p.status === "refunded" && <small style={{ color: "#A12A1C" }}>iade edildi</small>}</td>
                <td className="num">{TL(p.commissionTl)}<small>%{p.commissionPct}</small></td>
                <td>{METHOD[p.method]}</td>
                <td><div className="acts">
                  <button type="button" className="adm-btn" disabled={busy === p.id} onClick={() => { if (confirm(p.status === "paid" ? "Bu ödeme iade edildi olarak işaretlensin mi?" : "İade geri alınsın mı?")) void run(p.id, `/api/admin/payments/${p.id}`, "PATCH", { status: p.status === "paid" ? "refunded" : "paid" }, "Ödeme güncellendi."); }}>{p.status === "paid" ? "İade" : "İadeyi geri al"}</button>
                  <button type="button" className="adm-btn adm-btn--danger" disabled={busy === p.id} onClick={() => { if (confirm("Ödeme kaydı silinsin mi? İşlem kaydında silme bilgisi kalır.")) void run(p.id, `/api/admin/payments/${p.id}`, "DELETE", undefined, "Ödeme silindi."); }}>Sil</button>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
