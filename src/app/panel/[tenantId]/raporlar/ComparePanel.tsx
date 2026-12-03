"use client";

import { useState } from "react";
import type { Comparison, Metrics } from "@/lib/period-compare";

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);
const MONTHS = ["O", "Ş", "M", "N", "M", "H", "T", "A", "E", "E", "K", "A"];
const MONTH_FULL = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" });
const lastDay = (to: string) => { const x = new Date(`${to}T12:00:00Z`); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };
const num = (n: number) => n.toLocaleString("tr-TR");
const pct = (n: number) => `%${n.toLocaleString("tr-TR")}`;
function change(cur: number, prev: number): number | null {
  if (!prev) return null;
  return Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
}

type Row = { label: string; get: (m: Metrics) => number; fmt: (n: number) => string; lowerIsBetter?: boolean; key?: boolean };

function Delta({ cur, prev, lowerIsBetter }: { cur: number; prev: number; lowerIsBetter?: boolean }) {
  const c = change(cur, prev);
  if (c === null) return <span className="pc-d">{cur ? "yeni" : "—"}</span>;
  if (c === 0) return <span className="pc-d">aynı</span>;
  const good = lowerIsBetter ? c < 0 : c > 0;
  return <span className={`pc-d ${good ? "is-up" : "is-down"}`}>{c > 0 ? "▲" : "▼"} %{Math.abs(c).toLocaleString("tr-TR")}</span>;
}

// Dönem karşılaştırma (sade): ana göstergeler kutu olarak, karşılaştırma ölçütü seçilebilir; ayrıntı tablosu açılır.
export function ComparePanel({ c }: { c: Comparison }) {
  const [vs, setVs] = useState<1 | 2>(1);
  const rows: Row[] = [
    { label: "Gelir", get: (m) => m.income, fmt: TL, key: true },
    { label: "Gider", get: (m) => m.expense, fmt: TL, lowerIsBetter: true, key: true },
    { label: "Net", get: (m) => m.net, fmt: TL, key: true },
    { label: "Tahsilat sayısı", get: (m) => m.incomeCount, fmt: num },
    { label: "Ortalama tahsilat", get: (m) => m.avgIncome, fmt: TL },
    { label: "Randevu", get: (m) => m.appts, fmt: num, key: !c.metrics[0].venue },
    { label: "Tamamlanan randevu", get: (m) => m.completed, fmt: num },
    { label: "İptal edilen randevu", get: (m) => m.cancelled, fmt: num, lowerIsBetter: true },
    { label: "Yeni müşteri", get: (m) => m.newCustomers, fmt: num, key: true },
  ];
  if (c.metrics[0].venue) {
    rows.push(
      { label: "Satılan seans", get: (m) => m.venue!.sold, fmt: num, key: true },
      { label: "Doluluk", get: (m) => m.venue!.occupancy, fmt: pct, key: true },
      { label: "Sözleşme tutarı", get: (m) => m.venue!.contractTl, fmt: TL, key: true },
      { label: "Ortalama sözleşme", get: (m) => m.venue!.avgContract, fmt: TL },
      { label: "Toplam misafir", get: (m) => m.venue!.guests, fmt: num },
      { label: "Yeni teklif / kayıt", get: (m) => m.venue!.offers, fmt: num },
      { label: "Rezervasyona dönüşüm", get: (m) => m.venue!.conversion, fmt: pct, key: true },
      { label: "İptal edilen seans", get: (m) => m.venue!.cancelled, fmt: num, lowerIsBetter: true },
    );
  }
  const cur = c.metrics[0], other = c.metrics[vs], w = c.windows[vs];
  const max = Math.max(1, ...c.months.flatMap((x) => [x.thisYear, x.lastYear]));
  const sumThis = c.months.reduce((a, x) => a + x.thisYear, 0), sumLast = c.months.reduce((a, x) => a + x.lastYear, 0);

  return (
    <section className="rp-card pc">
      <header className="pc-head">
        <div>
          <h2>Dönem karşılaştırma</h2>
          <p className="ca-muted">{day(c.windows[0].from)} – {day(lastDay(c.windows[0].to))} · karşısında {day(w.from)} – {day(lastDay(w.to))}</p>
        </div>
        <div className="pc-seg" role="group" aria-label="Karşılaştırma">
          <button type="button" aria-pressed={vs === 1} onClick={() => setVs(1)}>{c.windows[1].label}</button>
          <button type="button" aria-pressed={vs === 2} onClick={() => setVs(2)}>Geçen yıl</button>
        </div>
      </header>

      <div className="pc-layout">
        <ul className="pc-tiles">
          {rows.filter((r) => r.key).map((r) => (
            <li key={r.label} className="pc-tile">
              <span className="pc-tile__k">{r.label}</span>
              <strong>{r.fmt(r.get(cur))}</strong>
              <span className="pc-tile__v"><Delta cur={r.get(cur)} prev={r.get(other)} lowerIsBetter={r.lowerIsBetter} /><small>{r.fmt(r.get(other))}</small></span>
            </li>
          ))}
        </ul>

        <div className="pc-months">
          <p className="pc-legend"><span><i className="pc-k pc-k--now" />{c.year} <b>{TL(sumThis)}</b></span><span><i className="pc-k pc-k--last" />{c.year - 1} <b>{TL(sumLast)}</b></span></p>
          <div className="pc-bars" role="img" aria-label={`${c.year} ve ${c.year - 1} aylık gelir`}>
            {c.months.map((x) => (
              <div key={x.month} className="pc-col" title={`${MONTH_FULL[x.month - 1]} · ${c.year}: ${TL(x.thisYear)} · ${c.year - 1}: ${TL(x.lastYear)}`}>
                <div className="pc-pair">
                  <i className="pc-bar pc-bar--last" style={{ height: `${(x.lastYear / max) * 100}%` }} />
                  <i className="pc-bar pc-bar--now" style={{ height: `${(x.thisYear / max) * 100}%` }} />
                </div>
                <span>{MONTHS[x.month - 1]}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <details className="pc-more">
        <summary>Tüm göstergeler ({rows.length})</summary>
        <div className="pc-scroll">
          <table className="pc-table">
            <thead><tr><th scope="col">Gösterge</th><th scope="col">Bu dönem</th><th scope="col">{c.windows[1].label}</th><th scope="col">Geçen yıl</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label}>
                  <th scope="row">{r.label}</th>
                  <td><b>{r.fmt(r.get(cur))}</b></td>
                  <td>{r.fmt(r.get(c.metrics[1]))} <Delta cur={r.get(cur)} prev={r.get(c.metrics[1])} lowerIsBetter={r.lowerIsBetter} /></td>
                  <td>{r.fmt(r.get(c.metrics[2]))} <Delta cur={r.get(cur)} prev={r.get(c.metrics[2])} lowerIsBetter={r.lowerIsBetter} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
