"use client";

import { useCallback, useEffect, useState } from "react";
import type { StaffEarnings } from "@/lib/staff-earnings";

// Hakediş çekmecesi: seçilen ayın işleri, personele bağlı gelir, maaş + prim, ödemeler ve kalan bakiye; ödeme kaydı.
const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 2 }).format(n);
const DAY = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "Europe/Istanbul" });
const MONTH = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" });
const METHOD: Record<string, string> = { nakit: "Nakit", kart: "Kart", havale: "Havale / EFT" };

function shift(period: string, d: number): string {
  const [y, m] = period.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1 + d, 1));
  return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function EarningsDrawer({ tenantId, staffId, name, onClose }: { tenantId: string; staffId: string; name: string; onClose: () => void }) {
  const now = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date()).slice(0, 7);
  const [period, setPeriod] = useState(now);
  const [data, setData] = useState<StaffEarnings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("havale");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const base = `/api/tenants/${tenantId}/payroll/${staffId}`;

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch(`${base}/earnings?period=${period}`);
    if (!res.ok) { setData(null); setError(res.status === 403 ? "Bu bilgiyi yalnızca işletme sahibi görebilir." : "Hakediş yüklenemedi."); return; }
    const d = (await res.json()) as StaffEarnings;
    setData(d);
    setAmount(d.balanceTl > 0 ? String(d.balanceTl) : "");
  }, [base, period]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [onClose]);

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const res = await fetch(`${base}/payouts`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ period, amountTl: Number(amount.replace(",", ".")), method, note }) });
    setBusy(false);
    if (!res.ok) { setError("Ödeme kaydedilemedi. Tutarı kontrol edin."); return; }
    setNote("");
    await load();
  }
  async function undo(id: string) {
    if (!confirm("Bu ödeme ve kasadaki gider kaydı silinsin mi?")) return;
    const res = await fetch(`${base}/payouts/${id}`, { method: "DELETE", headers: { "Content-Type": "application/json" } });
    if (!res.ok) setError("Ödeme silinemedi."); else await load();
  }

  const label = MONTH.format(new Date(`${period}-01T00:00:00Z`));
  return (
    <div className="dr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dr" role="dialog" aria-modal="true" aria-label={`${name} hakediş`}>
        <header className="dr-head">
          <div><p className="dr-eyebrow"><span>Hakediş</span></p><h2>{name}</h2><p className="dr-desc">Maaş, prim ve yapılan ödemelerle dönem bakiyesi.</p></div>
          <button type="button" className="ap-icon-btn" onClick={onClose} aria-label="Kapat">✕</button>
        </header>
        <div className="dr-body">
          <div className="dr-form">
          <div className="he-period">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setPeriod(shift(period, -1))} aria-label="Önceki ay">‹</button>
            <strong aria-live="polite">{label}</strong>
            <button type="button" className="btn btn--ghost btn--sm" disabled={period >= now} onClick={() => setPeriod(shift(period, 1))} aria-label="Sonraki ay">›</button>
          </div>
          {error && <p role="alert" className="ap-error">{error}</p>}
          {!data ? (!error && <p className="ca-muted">Yükleniyor…</p>) : (
            <>
              <section className="he-sum" aria-label="Özet">
                <div><span>Hakediş</span><strong>{TL(data.earnedTl)}</strong><small>{data.plan ? [data.salaryTl > 0 ? `Maaş ${TL(data.salaryTl)}` : null, data.plan.primPercent > 0 ? `Prim %${data.plan.primPercent} → ${TL(data.primTl)}` : null].filter(Boolean).join(" + ") || "Plan tutarı yok" : "Maaş / prim planı yok"}</small></div>
                <div><span>Ödenen</span><strong>{TL(data.paidTl)}</strong><small>{data.payouts.length} ödeme</small></div>
                <div className={data.balanceTl > 0 ? "is-due" : data.balanceTl < 0 ? "is-over" : "is-ok"}><span>{data.balanceTl < 0 ? "Fazla ödeme" : "Kalan"}</span><strong>{TL(Math.abs(data.balanceTl))}</strong><small>{data.balanceTl === 0 ? "Hesap kapalı" : data.balanceTl > 0 ? "Ödenecek" : "Sonraki döneme mahsup edilebilir"}</small></div>
              </section>

              <section className="dr-sec">
                <h3 className="dr-sec__title">İşler <small className="he-muted">{data.jobs.done} tamamlandı · {data.jobs.total} randevu{data.jobs.noShow ? ` · ${data.jobs.noShow} gelmedi` : ""}{data.jobs.cancelled ? ` · ${data.jobs.cancelled} iptal` : ""}</small></h3>
                <h3 className="dr-sec__title">Personele bağlı gelir <small className="he-muted">{TL(data.incomeTl)}</small></h3>
                {data.income.length === 0 ? <p className="ca-muted">Bu dönemde personele bağlı gelir kaydı yok.</p> : (
                  <ul className="he-list">
                    {data.income.map((x, i) => <li key={i}><span>{DAY.format(new Date(x.date))}</span><span>{x.description}</span><b>{TL(x.amountTl)}</b></li>)}
                  </ul>
                )}
              </section>

              <section className="dr-sec">
                <h3 className="dr-sec__title">Ödemeler</h3>
                {data.payouts.length === 0 ? <p className="ca-muted">Bu dönem için ödeme yok.</p> : (
                  <ul className="he-list">
                    {data.payouts.map((x) => (
                      <li key={x.id}>
                        <span>{DAY.format(new Date(x.date))}</span>
                        <span>{x.note || "Hakediş ödemesi"} · {METHOD[x.method] ?? x.method}</span>
                        <b>{TL(x.amountTl)}</b>
                        {x.source === "elle" && <button type="button" className="he-undo" onClick={() => void undo(x.id)} aria-label="Ödemeyi sil">Sil</button>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <form className="dr-sec he-pay" onSubmit={pay}>
                <h3 className="dr-sec__title">Ödeme kaydet</h3>
                <div className="he-row">
                  <label className="ap-field">Tutar (₺)<input className="ap-input" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" /></label>
                  <label className="ap-field">Yöntem<select className="ap-input" value={method} onChange={(e) => setMethod(e.target.value)}>{Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                </div>
                <label className="ap-field">Not (isteğe bağlı)<input className="ap-input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Örn. avans, kalan prim" /></label>
                <p className="ca-muted">Ödeme kasaya "Hakediş" gideri olarak bu personel adına yazılır.</p>
                <button type="submit" className="btn btn--primary" disabled={busy || !amount}>{busy ? "Kaydediliyor…" : `${label} için ödeme kaydet`}</button>
              </form>
            </>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
