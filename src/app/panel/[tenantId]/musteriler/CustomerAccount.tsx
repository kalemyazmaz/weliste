"use client";

import { useCallback, useEffect, useState } from "react";

// Müşteri hesabı: açık bakiye, satış yapma, tahsilat ve geçmiş.

interface OpenItem { kind: "randevu" | "satis"; id: string; title: string; date: string; totalTl: number; paidTl: number; balanceTl: number }
interface Sale { id: string; date: string; items: Array<{ name: string; qty: number; unitTl: number }>; totalTl: number; paidTl: number; balanceTl: number; note: string; staffName: string | null }
interface Payment { kind: "randevu" | "satis"; title: string; amountTl: number; method: string; at: string }
interface Account { balanceTl: number; open: OpenItem[]; sales: Sale[]; payments: Payment[] }
export type AccountMode = "ozet" | "satis" | "tahsilat";
export interface CatalogItem { id: string; name: string; priceTl: number }

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(n);
const DAY = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Istanbul" });
const METHOD: Record<string, string> = { nakit: "Nakit", kart: "Kart", havale: "Havale" };
const FIELD: Record<string, string> = { items: "kalemler", "payment.amountTl": "tutar (bakiyeyi aşamaz)", "payment.method": "yöntem", note: "not" };

async function readError(res: Response): Promise<string> {
  if (res.status === 403) return "Bu işlem için yetkiniz yok.";
  if (res.status === 404) return "Müşteri bulunamadı.";
  const d = (await res.json().catch(() => ({}))) as { fields?: string[] };
  if (res.status === 422 && d.fields?.length) return `Lütfen kontrol edin: ${d.fields.map((f) => FIELD[f] ?? f).join(", ")}.`;
  return "İşlem tamamlanamadı.";
}

export function CustomerAccount({ tenantId, phone, name, mode, setMode, services, products, onBalance }: {
  tenantId: string; phone: string; name: string; mode: AccountMode; setMode: (m: AccountMode) => void;
  services: CatalogItem[]; products: CatalogItem[] | null; onBalance: (n: number) => void;
}) {
  const [acc, setAcc] = useState<Account | null>(null);
  const [failed, setFailed] = useState(false);
  const base = `/api/tenants/${tenantId}/customers/${phone}`;
  const load = useCallback(async () => {
    const r = await fetch(`${base}/account`);
    if (!r.ok) { setFailed(true); return; }
    const a = (await r.json()) as Account;
    setAcc(a);
    onBalance(a.balanceTl);
  }, [base, onBalance]);
  useEffect(() => { load(); }, [load]);

  if (failed) return <p className="ca-muted">Hesap bilgisi alınamadı.</p>;
  if (!acc) return <p className="ca-muted">Yükleniyor…</p>;

  return (
    <div className="ca">
      {mode === "satis" && <SaleForm base={base} name={name} services={services} products={products} onDone={() => { setMode("ozet"); load(); }} onCancel={() => setMode("ozet")} />}
      {mode === "tahsilat" && <CollectForm base={base} balance={acc.balanceTl} onDone={() => { setMode("ozet"); load(); }} onCancel={() => setMode("ozet")} />}

      <div className="ca-balance">
        <span>Açık bakiye</span>
        <strong>{TL(acc.balanceTl)}</strong>
      </div>

      <section className="ca-sec">
        <h3>Açık kalemler</h3>
        {acc.open.length === 0 ? <p className="ca-muted">Açık bakiye yok.</p> : (
          <ul className="ca-list">
            {acc.open.map((o) => (
              <li key={`${o.kind}-${o.id}`} className="ca-row">
                <span className="ca-row__main"><strong>{o.title}</strong><span>{o.kind === "randevu" ? "Randevu" : "Satış"} · {DAY.format(new Date(o.date))} · {TL(o.totalTl)} tutar, {TL(o.paidTl)} ödendi</span></span>
                <strong className="ca-num">{TL(o.balanceTl)}</strong>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="ca-sec">
        <h3>Satışlar</h3>
        {acc.sales.length === 0 ? <p className="ca-muted">Randevu dışı satış yok.</p> : (
          <ul className="ca-list">
            {acc.sales.map((s) => (
              <li key={s.id} className="ca-row">
                <span className="ca-row__main">
                  <strong>{s.items.map((i) => (i.qty > 1 ? `${i.name} × ${i.qty}` : i.name)).join(", ")}</strong>
                  <span>{DAY.format(new Date(s.date))}{s.staffName ? ` · ${s.staffName}` : ""}{s.balanceTl > 0 ? ` · Kalan ${TL(s.balanceTl)}` : " · Ödendi"}</span>
                </span>
                <strong className="ca-num">{TL(s.totalTl)}</strong>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="ca-sec">
        <h3>Ödemeler</h3>
        {acc.payments.length === 0 ? <p className="ca-muted">Henüz ödeme yok.</p> : (
          <ul className="ca-list">
            {acc.payments.map((p, k) => (
              <li key={k} className="ca-row">
                <span className="ca-row__main"><strong>{p.title}</strong><span>{DAY.format(new Date(p.at))} · {METHOD[p.method] ?? p.method}</span></span>
                <strong className="ca-num">{TL(p.amountTl)}</strong>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function SaleForm({ base, name, services, products, onDone, onCancel }: { base: string; name: string; services: CatalogItem[]; products: CatalogItem[] | null; onDone: () => void; onCancel: () => void }) {
  const catalog = [
    ...(products ?? []).map((p) => ({ key: `p:${p.id}`, label: `${p.name} (ürün)`, priceTl: p.priceTl })),
    ...services.map((s) => ({ key: `s:${s.id}`, label: `${s.name} (hizmet)`, priceTl: s.priceTl })),
  ];
  const [rows, setRows] = useState<Array<{ key: string; qty: number }>>(catalog[0] ? [{ key: catalog[0].key, qty: 1 }] : []);
  const [pay, setPay] = useState("");
  const [method, setMethod] = useState("nakit");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const total = rows.reduce((a, r) => a + (catalog.find((c) => c.key === r.key)?.priceTl ?? 0) * r.qty, 0);
  const paid = Number(pay.replace(",", ".")) || 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (paid > total) { setError("Alınan ödeme toplamı aşamaz."); return; }
    setBusy(true); setError(null);
    const items = rows.map((r) => (r.key.startsWith("p:") ? { productId: r.key.slice(2), qty: r.qty } : { serviceId: r.key.slice(2), qty: r.qty }));
    const res = await fetch(`${base}/sales`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items, payment: paid > 0 ? { amountTl: paid, method } : null, note, customerName: name }) });
    setBusy(false);
    if (res.ok) onDone(); else setError(await readError(res));
  }

  if (!catalog.length) return <div className="ca-form"><p className="ca-muted">Satış için önce Hizmetler sayfasından hizmet veya ürün ekleyin.</p><button type="button" className="btn btn--ghost btn--sm" onClick={onCancel}>Kapat</button></div>;

  return (
    <form className="ca-form" onSubmit={submit}>
      <h3>Satış yap</h3>
      {rows.map((r, k) => (
        <div key={k} className="ca-item">
          <select className="ap-input" value={r.key} onChange={(e) => setRows(rows.map((x, j) => (j === k ? { ...x, key: e.target.value } : x)))} aria-label="Ürün veya hizmet">
            {catalog.map((c) => <option key={c.key} value={c.key}>{c.label} · {TL(c.priceTl)}</option>)}
          </select>
          <input className="ap-input ap-input--qty" type="number" min={1} max={99} value={r.qty} onChange={(e) => setRows(rows.map((x, j) => (j === k ? { ...x, qty: Math.max(1, Math.min(99, Number(e.target.value) || 1)) } : x)))} aria-label="Adet" />
          <button type="button" className="ap-icon-btn" onClick={() => setRows(rows.filter((_, j) => j !== k))} aria-label="Kalemi kaldır" disabled={rows.length === 1}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
      ))}
      <button type="button" className="btn btn--ghost btn--sm ca-add" onClick={() => setRows([...rows, { key: catalog[0].key, qty: 1 }])}>+ Kalem ekle</button>
      <div className="ca-grid">
        <label className="ap-field">Alınan ödeme<input className="ap-input" inputMode="decimal" placeholder={String(total)} value={pay} onChange={(e) => setPay(e.target.value)} /></label>
        <label className="ap-field">Yöntem<select className="ap-input" value={method} onChange={(e) => setMethod(e.target.value)}>{Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <label className="ap-field">Not<input className="ap-input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="ap-bill">
        <div className="ap-bill__row ap-bill__row--total"><span>Toplam</span><span>{TL(total)}</span></div>
        {paid > 0 && <div className="ap-bill__row ap-bill__row--muted"><span>Alınan ödeme</span><span>−{TL(paid)}</span></div>}
        <div className="ap-bill__row ap-bill__row--balance"><span>Bakiyeye yazılacak</span><span>{TL(Math.max(0, total - paid))}</span></div>
      </div>
      {error && <p role="alert" className="ap-error">{error}</p>}
      <div className="ap-actions">
        <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>{busy ? "Kaydediliyor…" : "Satışı kaydet"}</button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onCancel}>Vazgeç</button>
      </div>
    </form>
  );
}

function CollectForm({ base, balance, onDone, onCancel }: { base: string; balance: number; onDone: () => void; onCancel: () => void }) {
  const [pay, setPay] = useState(balance > 0 ? String(balance) : "");
  const [method, setMethod] = useState("nakit");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const res = await fetch(`${base}/collect`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amountTl: Number(pay.replace(",", ".")), method }) });
    setBusy(false);
    if (res.ok) onDone(); else setError(await readError(res));
  }
  if (balance <= 0) return <div className="ca-form"><p className="ca-muted">Bu müşterinin açık bakiyesi yok.</p><button type="button" className="btn btn--ghost btn--sm" onClick={onCancel}>Kapat</button></div>;
  return (
    <form className="ca-form" onSubmit={submit}>
      <h3>Tahsilat yap</h3>
      <p className="ca-muted">Tutar, açık kalemlere en eskiden başlayarak uygulanır ve kasaya gelir olarak yazılır.</p>
      <div className="ca-grid">
        <label className="ap-field">Tutar (en fazla {TL(balance)})<input className="ap-input" inputMode="decimal" required value={pay} onChange={(e) => setPay(e.target.value)} /></label>
        <label className="ap-field">Yöntem<select className="ap-input" value={method} onChange={(e) => setMethod(e.target.value)}>{Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      {error && <p role="alert" className="ap-error">{error}</p>}
      <div className="ap-actions">
        <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>{busy ? "Kaydediliyor…" : "Tahsilatı kaydet"}</button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onCancel}>Vazgeç</button>
      </div>
    </form>
  );
}
